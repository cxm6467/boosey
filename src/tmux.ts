import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** List active tmux session names */
export async function listSessions(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync("tmux", ["list-sessions", "-F", "#{session_name}"]);
    return stdout.split("\n").map((l) => l.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

/** Check whether a named tmux session exists */
export async function sessionExists(name: string): Promise<boolean> {
  const sessions = await listSessions();
  return sessions.includes(name);
}

/**
 * Create a detached tmux session running the given command.
 * No-ops if the session already exists.
 */
export function spawnSession(
  sessionName: string,
  command: string,
  args: string[] = [],
  cwd?: string,
): void {
  // -d  detach immediately
  // -s  session name
  // -x/-y  give it a reasonable default size
  const child = spawn(
    "tmux",
    ["new-session", "-d", "-s", sessionName, "-x", "220", "-y", "50", command, ...args],
    { cwd, detached: true, stdio: "ignore", env: process.env },
  );
  child.unref();
}

/** Kill a named tmux session */
export async function killSession(name: string): Promise<void> {
  try {
    await execFileAsync("tmux", ["kill-session", "-t", name]);
  } catch {
    // already gone
  }
}

/** Kill all boosey-managed sessions (prefixed with "boosey-") */
export async function killAllBooseySessions(): Promise<void> {
  const sessions = await listSessions();
  await Promise.all(
    sessions.filter((s) => s.startsWith("boosey-")).map((s) => killSession(s)),
  );
}

/** Derive a stable tmux session name from a Mattermost thread root post ID */
export function sessionNameFor(rootId: string): string {
  return `boosey-${rootId.slice(0, 12)}`;
}

/**
 * Capture the current pane output of a session.
 * Useful for reading back what Claude printed.
 */
export async function capturePane(sessionName: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("tmux", [
      "capture-pane", "-pt", sessionName, "-S", "-", "-E", "-",
    ]);
    return stdout;
  } catch {
    return "";
  }
}
