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
