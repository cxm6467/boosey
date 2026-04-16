import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface ZellijSession {
  name: string;
  /** Logical name for the pane running claude within the session */
  paneName: string;
}

/** List active zellij session names */
export async function listSessions(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync("zellij", ["list-sessions", "--no-formatting"]);
    return stdout
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Check whether a named zellij session exists */
export async function sessionExists(name: string): Promise<boolean> {
  const sessions = await listSessions();
  return sessions.some((s) => s === name || s.startsWith(`${name} `));
}

/**
 * Spawn a command in a new zellij session.
 * Returns immediately — the session runs detached.
 */
export function spawnSession(sessionName: string, command: string, args: string[] = [], cwd?: string, env?: NodeJS.ProcessEnv): void {
  const child = spawn(
    "zellij",
    [
      "--session", sessionName,
      "run", "--floating", "--",
      command, ...args,
    ],
    {
      cwd,
      detached: true,
      stdio: "ignore",
      env: env ? { ...process.env, ...env } : process.env,
    },
  );
  child.unref();
}

/**
 * Send a shell command into an existing zellij session by
 * opening a new pane that runs the given command.
 */
export function runInSession(sessionName: string, command: string, args: string[] = [], cwd?: string): void {
  const child = spawn(
    "zellij",
    [
      "--session", sessionName,
      "run", "--",
      command, ...args,
    ],
    {
      cwd,
      detached: true,
      stdio: "ignore",
    },
  );
  child.unref();
}

/** Kill a named zellij session */
export async function killSession(name: string): Promise<void> {
  try {
    await execFileAsync("zellij", ["kill-session", name]);
  } catch {
    // already gone
  }
}

/** Kill all boosey-managed sessions (prefixed with "boosey-") */
export async function killAllBooseySessions(): Promise<void> {
  const sessions = await listSessions();
  await Promise.all(
    sessions
      .filter((s) => s.startsWith("boosey-"))
      .map((s) => killSession(s)),
  );
}

/** Derive a stable zellij session name from a Mattermost thread root post ID */
export function sessionNameFor(rootId: string): string {
  return `boosey-${rootId.slice(0, 12)}`;
}
