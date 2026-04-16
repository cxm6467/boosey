import { loadConfig } from "./config.js";
import { MattermostClient, type PostData } from "./mattermost.js";
import { extractModel } from "./models.js";
import { parseCommand } from "./command-parser.js";
import { runModel, type AbortFn } from "./runner.js";
import {
  loadSessions,
  getOrCreateSession,
  getSession,
  updateSession,
  allSessions,
} from "./session-store.js";
import { availableProviders } from "./providers.js";
import { registerShutdownHandlers, onShutdown } from "./shutdown.js";
import { log, t, MODE } from "./theme.js";
import { createDashboardServer, notifyDashboard } from "./dashboard/server.js";
import { sessionNameFor, spawnSession, sessionExists } from "./tmux.js";

const STREAM_UPDATE_MS = 800;
const TYPING_INDICATOR = " ▌";

const config = loadConfig();
const client = new MattermostClient(config);

/** Active abort handles keyed by thread root ID */
const activeRuns = new Map<string, AbortFn>();

// ── Message handler ────────────────────────────────────────────────────────

async function handleMessage(post: PostData) {
  const threadId = post.root_id || post.id;
  const cmd = parseCommand(post.message);

  // ── Bot commands ────────────────────────────────────────────────────────

  if (cmd.type === "!help") {
    await client.postMessage(post.channel_id, helpText(), threadId);
    return;
  }

  if (cmd.type === "!sessions") {
    const sessions = allSessions();
    if (sessions.length === 0) {
      await client.postMessage(post.channel_id, "_No active sessions._", threadId);
    } else {
      const lines = sessions.map((s) =>
        `- thread \`${s.threadRootId.slice(0, 8)}\` · **${s.model.opencodeModel}** · ${s.busy ? "busy" : "idle"} · turns: ${s.turns} · $${s.totalCostUsd.toFixed(4)} · cwd: \`${s.cwd}\``
      );
      await client.postMessage(post.channel_id, lines.join("\n"), threadId);
    }
    return;
  }

  if (cmd.type === "!stats") {
    const session = getSession(threadId);
    if (!session) {
      await client.postMessage(post.channel_id, "_No session in this thread yet._", threadId);
    } else {
      const age = Math.round((Date.now() - new Date(session.lastActivity).getTime()) / 1000);
      await client.postMessage(
        post.channel_id,
        [
          `**Session stats** (thread \`${threadId.slice(0, 8)}\`)`,
          `Model: \`${session.model.opencodeModel}\``,
          `Turns: ${session.turns}`,
          `Total cost: $${session.totalCostUsd.toFixed(4)}`,
          `Last active: ${age}s ago`,
          `Working dir: \`${session.cwd}\``,
        ].join("\n"),
        threadId,
      );
    }
    return;
  }

  if (cmd.type === "!stop") {
    const abort = activeRuns.get(threadId);
    if (abort) {
      abort();
      activeRuns.delete(threadId);
      updateSession(threadId, { busy: false });
      await client.postMessage(post.channel_id, "_Stopped._", threadId);
    } else {
      await client.postMessage(post.channel_id, "_Nothing running in this thread._", threadId);
    }
    return;
  }

  if (cmd.type === "!cd") {
    const session = getSession(threadId);
    if (!session) {
      await client.postMessage(post.channel_id, "_No session in this thread yet._", threadId);
    } else {
      const dir = cmd.args || config.claudeWorkDir;
      updateSession(threadId, { cwd: dir });
      await client.postMessage(post.channel_id, `_Working directory set to \`${dir}\`._`, threadId);
    }
    return;
  }

  if (cmd.type === "!model") {
    const providers = availableProviders().map((p) => `**${p.name}**`).join(", ");
    const session = getSession(threadId);
    const current = session ? `Current: \`${session.model.opencodeModel}\`` : "";
    await client.postMessage(
      post.channel_id,
      [
        current,
        `Available providers: ${providers}`,
        "",
        "Usage: `@alias` or `@provider/model` anywhere in a message.",
        "Aliases: `opus` `sonnet` `haiku` `gemini` `gemini-pro` `gpt4o` `o3` `llama` `mistral`",
      ].filter(Boolean).join("\n"),
      threadId,
    );
    return;
  }

  // ── AI message ──────────────────────────────────────────────────────────

  if (activeRuns.has(threadId)) {
    await client.postMessage(
      post.channel_id,
      "_Still working — send `!stop` to cancel._",
      threadId,
    );
    return;
  }

  const { spec, cleaned } = extractModel(post.message, config.defaultModel);
  const prompt = cleaned.trim();
  if (!prompt) return;

  const session = getOrCreateSession(threadId, post.channel_id, spec, config.claudeWorkDir);
  updateSession(threadId, { busy: true, model: spec });
  notifyDashboard();

  log.info(`[${threadId.slice(0, 8)}] ${t.accent(spec.opencodeModel)} — ${t.muted(prompt.slice(0, 60))}`);

  // Ensure a tmux session exists for this thread (for dashboard attach)
  const tmuxName = sessionNameFor(threadId);
  if (!(await sessionExists(tmuxName))) {
    spawnSession(tmuxName, "claude", [], session.cwd);
    log.muted(`[${threadId.slice(0, 8)}] tmux session ${t.muted(tmuxName)} created`);
  }

  let replyId: string;
  try {
    replyId = await client.postMessage(post.channel_id, TYPING_INDICATOR, threadId);
    log.muted(`[${threadId.slice(0, 8)}] placeholder post ${replyId}`);
  } catch (err) {
    log.error(`[${threadId.slice(0, 8)}] failed to create placeholder post:`, err);
    updateSession(threadId, { busy: false });
    return;
  }

  let accumulated = "";
  let lastUpdate = Date.now();

  const abort = runModel({
    prompt,
    model: spec,
    resumeSessionId: session.claudeSessionId,
    cwd: session.cwd,

    onChunk: async (chunk) => {
      accumulated += chunk;
      if (Date.now() - lastUpdate >= STREAM_UPDATE_MS) {
        lastUpdate = Date.now();
        try {
          await client.updatePost(replyId, accumulated + TYPING_INDICATOR);
        } catch (err) {
          log.error(`[${threadId.slice(0, 8)}] stream update failed:`, err);
        }
      }
    },

    onDone: async (result) => {
      activeRuns.delete(threadId);
      const s = getSession(threadId);
      updateSession(threadId, {
        claudeSessionId: result.sessionId ?? s?.claudeSessionId,
        busy: false,
        turns: (s?.turns ?? 0) + 1,
        totalCostUsd: (s?.totalCostUsd ?? 0) + (result.costUsd ?? 0),
      });
      const final = result.fullText || accumulated;
      const footer = result.costUsd ? `\n\n_$${result.costUsd.toFixed(4)}_` : "";
      try {
        await client.updatePost(replyId, final + footer);
        log.success(`[${threadId.slice(0, 8)}] done ${result.costUsd ? t.cost(`$${result.costUsd.toFixed(4)}`) : ""}`);
        notifyDashboard();
      } catch (err) {
        log.error(`[${threadId.slice(0, 8)}] final update failed:`, err);
      }
    },

    onError: async (err) => {
      activeRuns.delete(threadId);
      updateSession(threadId, { busy: false });
      notifyDashboard();
      log.error(`[${threadId.slice(0, 8)}]`, err.message);
      try {
        await client.updatePost(replyId, `_Error: ${err.message}_`);
      } catch (e) {
        log.error(`[${threadId.slice(0, 8)}] error update failed:`, e);
      }
    },
  });

  activeRuns.set(threadId, abort);
}

// ── Help text ──────────────────────────────────────────────────────────────

function helpText(): string {
  return [
    "**Boosey** — multi-provider AI bot",
    "",
    "**Model selection** (put anywhere in your message):",
    "`@opus` `@sonnet` `@haiku` — Anthropic",
    "`@gemini` `@gemini-pro` — Google",
    "`@gpt4o` `@o3` — OpenAI",
    "`@llama` `@mistral` — Groq / Mistral",
    "`@openrouter/deepseek/deepseek-r1` — any OpenRouter model",
    "`@ollama/llama3` — local via Ollama",
    "",
    "**Commands:**",
    "`!help` — this message",
    "`!stop` — cancel the current response",
    "`!sessions` — list all sessions",
    "`!stats` — cost & turn count for this thread",
    "`!model` — show available providers",
    "`!cd <path>` — change working directory for this thread",
  ].join("\n");
}

// ── Boot ───────────────────────────────────────────────────────────────────

async function main() {
  registerShutdownHandlers();
  loadSessions();

  // Drain active runs on shutdown
  onShutdown(async () => {
    if (activeRuns.size > 0) {
      log.warn(`Aborting ${activeRuns.size} active run(s)…`);
      for (const abort of activeRuns.values()) abort();
    }
  });

  const dashPort = Number(process.env.DASHBOARD_PORT ?? 3141);
  createDashboardServer(dashPort);

  log.info(`Default model: ${t.accent(config.defaultModel.opencodeModel)}`);
  log.info(`Color mode:    ${t.accent(MODE)}`);
  log.info(`Providers:     ${availableProviders().map((p) => t.label(p.name)).join("  ")}`);

  client.onMessage(async (post) => {
    try {
      await handleMessage(post);
    } catch (err) {
      log.error("Unhandled error:", err);
    }
  });

  client.connect();
}

main().catch((err) => {
  log.error(err);
  process.exit(1);
});
