import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ModelSpec } from "./models.js";
import { log } from "./theme.js";

export interface SessionState {
  threadRootId: string;
  channelId: string;
  model: ModelSpec;
  /** claude --resume session ID, set after first turn */
  claudeSessionId?: string;
  cwd: string;
  lastActivity: string; // ISO string for JSON serialisation
  busy: boolean;
  /** Running total cost in USD across all turns */
  totalCostUsd: number;
  /** Total turns in this session */
  turns: number;
}

const CONFIG_DIR = join(homedir(), ".config", "boosey");
const SESSIONS_FILE = join(CONFIG_DIR, "sessions.json");
const ARCHIVE_DIR = join(CONFIG_DIR, "archive");

// ── In-memory store ────────────────────────────────────────────────────────

const store = new Map<string, SessionState>();

// ── Persistence ────────────────────────────────────────────────────────────

function ensureDir() {
  if (!existsSync(CONFIG_DIR)) mkdirSync(CONFIG_DIR, { recursive: true });
}

export function loadSessions(): void {
  ensureDir();
  if (!existsSync(SESSIONS_FILE)) return;
  try {
    const raw = JSON.parse(readFileSync(SESSIONS_FILE, "utf8")) as SessionState[];
    for (const s of raw) {
      // Reset busy flag — we can't know if processes survived
      store.set(s.threadRootId, { ...s, busy: false });
    }
    log.info(`Loaded ${store.size} session(s) from disk`);
  } catch (err) {
    log.warn("Could not load sessions from disk:", err);
  }
}

function persist(): void {
  ensureDir();
  try {
    writeFileSync(SESSIONS_FILE, JSON.stringify([...store.values()], null, 2));
  } catch (err) {
    log.warn("Could not persist sessions:", err);
  }
}

// ── CRUD ───────────────────────────────────────────────────────────────────

export function getSession(threadRootId: string): SessionState | undefined {
  return store.get(threadRootId);
}

export function getOrCreateSession(
  threadRootId: string,
  channelId: string,
  model: ModelSpec,
  cwd: string,
): SessionState {
  const existing = store.get(threadRootId);
  if (existing) return existing;
  const session: SessionState = {
    threadRootId,
    channelId,
    model,
    cwd,
    lastActivity: new Date().toISOString(),
    busy: false,
    totalCostUsd: 0,
    turns: 0,
  };
  store.set(threadRootId, session);
  persist();
  return session;
}

export function updateSession(threadRootId: string, patch: Partial<SessionState>): void {
  const s = store.get(threadRootId);
  if (s) {
    Object.assign(s, patch, { lastActivity: new Date().toISOString() });
    persist();
  }
}

export function deleteSession(threadRootId: string): void {
  store.delete(threadRootId);
  persist();
}

export function allSessions(): SessionState[] {
  return [...store.values()];
}

// ── Archiving ──────────────────────────────────────────────────────────────

export function archiveSessions(inactiveDays: number): number {
  ensureDir();
  if (!existsSync(ARCHIVE_DIR)) mkdirSync(ARCHIVE_DIR, { recursive: true });

  const now = new Date();
  const cutoff = new Date(now.getTime() - inactiveDays * 24 * 60 * 60 * 1000);

  const toArchive: SessionState[] = [];

  for (const [threadId, session] of store) {
    const lastActivity = new Date(session.lastActivity);
    if (lastActivity < cutoff) {
      toArchive.push(session);
      store.delete(threadId);
    }
  }

  if (toArchive.length === 0) return 0;

  // Write archive file with timestamp
  const timestamp = now.toISOString().replace(/[:.]/g, "-").split("T")[0];
  const archiveFile = join(ARCHIVE_DIR, `sessions-${timestamp}.json`);

  try {
    // Append to archive file if it exists today
    let existing: SessionState[] = [];
    if (existsSync(archiveFile)) {
      const raw = readFileSync(archiveFile, "utf8");
      existing = JSON.parse(raw) as SessionState[];
    }

    const combined = [...existing, ...toArchive];
    writeFileSync(archiveFile, JSON.stringify(combined, null, 2));

    // Persist updated active sessions
    persist();

    log.info(`Archived ${toArchive.length} inactive session(s) to ${archiveFile}`);
    return toArchive.length;
  } catch (err) {
    log.error("Failed to archive sessions:", err);
    // Restore to store if archiving failed
    for (const session of toArchive) {
      store.set(session.threadRootId, session);
    }
    return 0;
  }
}
