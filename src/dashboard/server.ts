import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { streamSSE } from "hono/streaming";
import { spawn } from "node:child_process";
import { allSessions, getSession, deleteSession } from "../session-store.js";
import { sessionNameFor, killSession, capturePane, sessionExists } from "../tmux.js";
import { log, t } from "../theme.js";
import { getRecentMessages, getMessagesByThread } from "../message-store.js";
import { buildAttachCommand } from "../terminal.js";

/** SSE subscribers — notified whenever session state changes */
const subscribers = new Set<(data: string) => void>();

export function notifyDashboard() {
  const payload = JSON.stringify(allSessions());
  for (const send of subscribers) send(payload);
}

export function createDashboardServer(port: number) {
  const app = new Hono();

  // ── Static UI ─────────────────────────────────────────────────────────────
  app.use("/ui/*", serveStatic({ root: "./src/dashboard/public", rewriteRequestPath: (p) => p.replace(/^\/ui/, "") }));
  app.get("/", (c) => c.redirect("/ui/"));

  // ── REST: sessions ────────────────────────────────────────────────────────
  app.get("/api/sessions", (c) => c.json(allSessions()));

  app.delete("/api/sessions/:threadId", async (c) => {
    const { threadId } = c.req.param();
    const session = getSession(threadId);
    if (!session) return c.json({ error: "not found" }, 404);
    await killSession(sessionNameFor(threadId));
    deleteSession(threadId);
    notifyDashboard();
    return c.json({ ok: true });
  });

  // ── REST: messages ────────────────────────────────────────────────────────
  app.get("/api/messages", (c) => {
    const limit = Number(c.req.query("limit") ?? "50");
    return c.json(getRecentMessages(limit));
  });

  app.get("/api/messages/thread/:threadId", (c) => {
    const { threadId } = c.req.param();
    const limit = Number(c.req.query("limit") ?? "20");
    return c.json(getMessagesByThread(threadId, limit));
  });

  // ── Live pane output ──────────────────────────────────────────────────────
  app.get("/api/sessions/:threadId/pane", async (c) => {
    const { threadId } = c.req.param();
    const session = getSession(threadId);
    if (!session) return c.json({ error: "not found" }, 404);

    const tmuxName = sessionNameFor(threadId);
    const alive = await sessionExists(tmuxName);
    if (!alive) return c.json({ lines: [], alive: false });

    const raw = await capturePane(tmuxName);
    // Trim trailing blank lines, keep last 30 lines
    const lines = raw.split("\n").slice(-30);
    return c.json({ lines, alive: true });
  });

  // ── Attach: open terminal → tmux ──────────────────────────────────────────
  app.post("/api/sessions/:threadId/attach", async (c) => {
    const { threadId } = c.req.param();
    const session = getSession(threadId);
    if (!session) return c.json({ error: "not found" }, 404);

    const tmuxName = sessionNameFor(threadId);
    const attachCmd = buildAttachCommand(tmuxName);

    if (!attachCmd) {
      return c.json({ error: "No terminal emulator found. Set TERMINAL env var." }, 500);
    }

    // Spawn detached terminal process
    const child = spawn(
      attachCmd.command,
      attachCmd.args,
      { detached: true, stdio: "ignore", cwd: session.cwd, env: process.env },
    );
    child.unref();

    log.info(`Attach: ${t.accent(tmuxName)} → ${attachCmd.command}`);
    return c.json({ ok: true, session: tmuxName, terminal: attachCmd.command });
  });

  // ── SSE: live session list updates ───────────────────────────────────────
  app.get("/api/events", (c) => {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: JSON.stringify(allSessions()), event: "sessions" });

      const send = (data: string) =>
        stream.writeSSE({ data, event: "sessions" }).catch(() => {});

      subscribers.add(send);
      stream.onAbort(() => { subscribers.delete(send); });

      while (!stream.closed) {
        await stream.sleep(15_000);
        await stream.writeSSE({ data: "", event: "ping" }).catch(() => {});
      }
    });
  });

  serve({ fetch: app.fetch, port }, () => {
    log.success(`Dashboard running at ${t.accent(`http://localhost:${port}`)}`);
  });

  return app;
}
