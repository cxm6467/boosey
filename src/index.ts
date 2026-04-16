import { loadConfig } from "./config.js";
import { MattermostClient, type PostData } from "./mattermost.js";
import { extractModel } from "./models.js";
import { parseCommand } from "./command-parser.js";
import { runModel, type AbortFn } from "./runner.js";
import { runAider, type AiderAbortFn } from "./aider-runner.js";
import {
  loadSessions,
  getOrCreateSession,
  getSession,
  updateSession,
  allSessions,
  archiveSessions,
} from "./session-store.js";
import { availableProviders } from "./providers.js";
import { registerShutdownHandlers, onShutdown } from "./shutdown.js";
import { log, t, MODE } from "./theme.js";
import { createDashboardServer, notifyDashboard } from "./dashboard/server.js";
import { sessionNameFor, spawnSession, sessionExists } from "./tmux.js";
import { trackMessage } from "./message-store.js";
import { requestPermission } from "./permissions.js";
import { readFileSync } from "node:fs";
import { updateThreadSummary } from "./thread-summary.js";

const STREAM_UPDATE_MS = Number(process.env.STREAM_UPDATE_MS ?? 300);
const STREAM_UPDATE_MIN_CHARS = Number(process.env.STREAM_UPDATE_MIN_CHARS ?? 50);
const TYPING_INTERVAL_MS = 3000;

const config = loadConfig();
const client = new MattermostClient(config);

/** Active abort handles keyed by thread root ID */
const activeRuns = new Map<string, AbortFn>();

// ── Message handler ────────────────────────────────────────────────────────

async function handleMessage(post: PostData) {
  trackMessage(post);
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
        "Usage: `alias` or `provider/model` at start of message.",
        "Aliases: `opus` `sonnet` `haiku` `gemini` `gemini-pro` `gpt4o` `o3` `llama` `mistral` `llama3` `llama3-70b` `qwen` `deepseek` `phi`",
      ].filter(Boolean).join("\n"),
      threadId,
    );
    return;
  }

  if (cmd.type === "!archive") {
    const daysStr = cmd.args.trim();
    const days = daysStr ? parseFloat(daysStr) : config.archiveAfterDays;

    if (Number.isNaN(days) || days < 0) {
      await client.postMessage(post.channel_id, "_Usage: `!archive [days]`_", threadId);
      return;
    }

    const archived = archiveSessions(days);
    await client.postMessage(
      post.channel_id,
      `_Archived ${archived} session(s) older than ${days} day(s)._`,
      threadId,
    );
    return;
  }

  if (cmd.type === "!read") {
    // Demo command that shows the permission system in action
    const filePath = cmd.args.trim();
    if (!filePath) {
      await client.postMessage(post.channel_id, "_Usage: `!read <file-path>`_", threadId);
      return;
    }

    // Request permission if enabled
    if (config.requirePermissions) {
      const result = await requestPermission(client, {
        toolName: "Read",
        input: { file_path: filePath },
        threadId,
        channelId: post.channel_id,
      });

      if (!result.approved) {
        await client.postMessage(
          post.channel_id,
          "❌ _Permission denied - system admin did not approve_",
          threadId,
        );
        return;
      }

      if (result.alwaysAllow) {
        log.info(`[permission] Read now always allowed for future requests`);
      }
    }

    // Read and display file (with safety limits)
    try {
      const content = readFileSync(filePath, "utf-8");
      const preview = content.length > 2000 ? content.slice(0, 2000) + "\n\n_(truncated)_" : content;
      await client.postMessage(post.channel_id, `\`\`\`\n${preview}\n\`\`\``, threadId);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      await client.postMessage(post.channel_id, `❌ _Error reading file: ${errorMsg}_`, threadId);
    }

    return;
  }

  if (cmd.type === "!aider") {
    // Parse: !aider <files>: <prompt>
    // Example: !aider src/index.ts src/models.ts: add error handling
    const colonIdx = cmd.args.indexOf(":");
    let files: string[] = [];
    let prompt: string;

    if (colonIdx === -1) {
      // No colon, treat entire args as prompt, use session's cwd
      prompt = cmd.args.trim();
    } else {
      // Split on colon: files before, prompt after
      const filesStr = cmd.args.slice(0, colonIdx).trim();
      prompt = cmd.args.slice(colonIdx + 1).trim();
      files = filesStr.split(/\s+/).filter((f) => f.length > 0);
    }

    if (!prompt) {
      await client.postMessage(post.channel_id, "_Usage: `!aider [files...]: <prompt>`_", threadId);
      return;
    }

    const session = getOrCreateSession(threadId, post.channel_id, config.defaultModel, config.claudeWorkDir);
    const model = session.model;
    const cwd = session.cwd;

    updateSession(threadId, { busy: true });
    notifyDashboard();

    log.info(`[${threadId.slice(0, 8)}] aider ${t.accent(model.opencodeModel)} — ${t.muted(prompt.slice(0, 60))}`);

    let replyId: string | null = null;
    let accumulated = "";
    let lastUpdate = Date.now();
    let lastUpdateLength = 0;
    let typingInterval: NodeJS.Timeout | null = null;

    const startTyping = () => {
      typingInterval = setInterval(async () => {
        try {
          await client.sendTyping(post.channel_id, threadId);
        } catch (err) {
          log.error(`[${threadId.slice(0, 8)}] typing indicator failed:`, err);
        }
      }, TYPING_INTERVAL_MS);
    };

    const stopTyping = () => {
      if (typingInterval) {
        clearInterval(typingInterval);
        typingInterval = null;
      }
    };

    startTyping();

    const abort: AiderAbortFn = runAider(
      { prompt, files, model, cwd },
      {
        onChunk: async (chunk) => {
          accumulated += chunk;
          const timeSinceUpdate = Date.now() - lastUpdate;
          const charsSinceUpdate = accumulated.length - lastUpdateLength;

          if (timeSinceUpdate >= STREAM_UPDATE_MS && charsSinceUpdate >= STREAM_UPDATE_MIN_CHARS) {
            lastUpdate = Date.now();
            lastUpdateLength = accumulated.length;

            try {
              if (!replyId) {
                replyId = await client.postMessage(post.channel_id, accumulated, threadId);
                log.muted(`[${threadId.slice(0, 8)}] created aider reply ${replyId}`);
                stopTyping();
              } else {
                await client.updatePost(replyId, accumulated);
              }
            } catch (err) {
              log.error(`[${threadId.slice(0, 8)}] aider stream update failed:`, err);
            }
          }
        },

        onDone: async (result) => {
          stopTyping();
          activeRuns.delete(threadId);
          updateSession(threadId, { busy: false });
          notifyDashboard();

          const final = result.fullText || accumulated;
          try {
            if (!replyId) {
              await client.postMessage(post.channel_id, final, threadId);
            } else {
              await client.updatePost(replyId, final);
            }
            log.success(`[${threadId.slice(0, 8)}] aider done`);
          } catch (err) {
            log.error(`[${threadId.slice(0, 8)}] aider final update failed:`, err);
          }
        },

        onError: async (err) => {
          stopTyping();
          activeRuns.delete(threadId);
          updateSession(threadId, { busy: false });
          notifyDashboard();

          log.error(`[${threadId.slice(0, 8)}] aider error:`, err.message);
          try {
            const errorMsg = `_Aider error: ${err.message}_`;
            if (!replyId) {
              await client.postMessage(post.channel_id, errorMsg, threadId);
            } else {
              await client.updatePost(replyId, errorMsg);
            }
          } catch (e) {
            log.error(`[${threadId.slice(0, 8)}] aider error update failed:`, e);
          }
        },
      },
    );

    activeRuns.set(threadId, abort);
    return;
  }

  // ── AI message ──────────────────────────────────────────────────────────

  if (activeRuns.has(threadId)) {
    // Silently ignore - typing indicator already shows we're working
    log.muted(`[${threadId.slice(0, 8)}] already busy, ignoring message`);
    return;
  }

  // Strip bot mention: " @boosey @llama3 test" → "@llama3 test"
  let messageToProcess = post.message.trim().replace(/^@\w+\s*/, "").trim();

  // Skip empty messages
  if (!messageToProcess) {
    return;
  }

  const { spec, cleaned } = extractModel(messageToProcess, config.defaultModel);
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

  let replyId: string | null = null;
  let accumulated = "";
  let lastUpdate = Date.now();
  let lastUpdateLength = 0;
  let typingInterval: NodeJS.Timeout | null = null;

  // Start typing indicator loop
  const startTyping = () => {
    typingInterval = setInterval(async () => {
      try {
        await client.sendTyping(post.channel_id, threadId);
      } catch (err) {
        log.error(`[${threadId.slice(0, 8)}] typing indicator failed:`, err);
      }
    }, TYPING_INTERVAL_MS);
  };

  const stopTyping = () => {
    if (typingInterval) {
      clearInterval(typingInterval);
      typingInterval = null;
    }
  };

  startTyping();

  const abort = runModel({
    prompt,
    model: spec,
    resumeSessionId: session.claudeSessionId,
    cwd: session.cwd,

    onChunk: async (chunk) => {
      accumulated += chunk;
      const timeSinceUpdate = Date.now() - lastUpdate;
      const charsSinceUpdate = accumulated.length - lastUpdateLength;

      // Update if enough time has passed AND we have meaningful new content
      if (timeSinceUpdate >= STREAM_UPDATE_MS && charsSinceUpdate >= STREAM_UPDATE_MIN_CHARS) {
        lastUpdate = Date.now();
        lastUpdateLength = accumulated.length;

        try {
          if (!replyId) {
            // Create initial post on first update
            replyId = await client.postMessage(post.channel_id, accumulated, threadId);
            log.muted(`[${threadId.slice(0, 8)}] created reply post ${replyId}`);
            stopTyping(); // Stop typing once we have a post
          } else {
            // Update existing post
            await client.updatePost(replyId, accumulated);
          }
        } catch (err) {
          log.error(`[${threadId.slice(0, 8)}] stream update failed:`, err);
        }
      }
    },

    onDone: async (result) => {
      stopTyping();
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
        if (!replyId) {
          // Create post if we never did (very fast response)
          await client.postMessage(post.channel_id, final + footer, threadId);
        } else {
          // Update existing post with final content
          await client.updatePost(replyId, final + footer);
        }
        log.success(`[${threadId.slice(0, 8)}] done ${result.costUsd ? t.cost(`$${result.costUsd.toFixed(4)}`) : ""}`);
        notifyDashboard();

        // Update thread summary with model, turns, and cost
        if (config.updateThreadSummary && replyId) {
          const updatedSession = getSession(threadId);
          if (updatedSession) {
            await updateThreadSummary(client, updatedSession, replyId, config);
          }
        }
      } catch (err) {
        log.error(`[${threadId.slice(0, 8)}] final update failed:`, err);
      }
    },

    onError: async (err) => {
      stopTyping();
      activeRuns.delete(threadId);
      updateSession(threadId, { busy: false });
      notifyDashboard();
      log.error(`[${threadId.slice(0, 8)}]`, err.message);
      try {
        const errorMsg = `_Error: ${err.message}_`;
        if (!replyId) {
          await client.postMessage(post.channel_id, errorMsg, threadId);
        } else {
          await client.updatePost(replyId, errorMsg);
        }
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
    "**Model selection** (put at start of message):",
    "`opus` `sonnet` `haiku` — Anthropic",
    "`gemini` `gemini-pro` — Google",
    "`gpt4o` `o3` — OpenAI",
    "`llama` `mistral` — Groq / Mistral",
    "`llama3` `qwen` `deepseek` `phi` — local Ollama models",
    "`openrouter/deepseek/deepseek-r1` — any OpenRouter model",
    "`ollama/llama3.1:8b` — any Ollama model by name",
    "",
    "**Commands:**",
    "`!help` — this message",
    "`!stop` — cancel the current response",
    "`!sessions` — list all sessions",
    "`!stats` — cost & turn count for this thread",
    "`!model` — show available providers",
    "`!cd <path>` — change working directory for this thread",
    "`!archive [days]` — archive sessions older than N days",
    "`!read <file>` — read a file (with permission system demo)",
    "`!aider [files...]: <prompt>` — use aider for quick code edits",
  ].join("\n");
}

// ── Boot ───────────────────────────────────────────────────────────────────

async function main() {
  registerShutdownHandlers();
  loadSessions();

  // Archive inactive sessions on schedule
  if (config.archiveAfterDays > 0) {
    // Run archiving immediately on startup, then every 6 hours
    archiveSessions(config.archiveAfterDays);
    const archiveIntervalMs = 6 * 60 * 60 * 1000; // 6 hours
    setInterval(() => {
      archiveSessions(config.archiveAfterDays);
    }, archiveIntervalMs);
    log.info(`Archiving sessions older than ${config.archiveAfterDays} day(s)`);
  }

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
