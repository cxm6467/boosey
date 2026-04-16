import { execSync } from "node:child_process";

/**
 * Detect the best available terminal emulator on the system.
 * Priority order: WezTerm, iTerm2, Terminal.app (macOS default)
 */
export function detectTerminal(): string | null {
  const envTerminal = process.env.TERMINAL;

  if (envTerminal) {
    return envTerminal;
  }

  // Try each terminal in priority order
  const terminals = ["wezterm", "iterm", "terminal", "kitty", "alacritty"];

  for (const term of terminals) {
    if (isTerminalAvailable(term)) {
      return term;
    }
  }

  return null;
}

function isTerminalAvailable(terminal: string): boolean {
  try {
    switch (terminal) {
      case "wezterm":
        // Safe: no user input, just checking if command exists
        execSync("which wezterm", { stdio: "ignore" });
        return true;
      case "iterm":
        // Safe: no user input, checking if app exists via AppleScript
        execSync('osascript -e \'id of application "iTerm"\'', { stdio: "ignore" });
        return true;
      case "terminal":
        // Terminal.app is always available on macOS
        return process.platform === "darwin";
      case "kitty":
        execSync("which kitty", { stdio: "ignore" });
        return true;
      case "alacritty":
        execSync("which alacritty", { stdio: "ignore" });
        return true;
      default:
        return false;
    }
  } catch {
    return false;
  }
}

/**
 * Build the spawn arguments for attaching to a tmux session.
 * Returns null if no terminal is available.
 */
export function buildAttachCommand(sessionName: string): { command: string; args: string[] } | null {
  const terminal = detectTerminal();

  if (!terminal) {
    return null;
  }

  switch (terminal) {
    case "wezterm":
      return {
        command: "wezterm",
        args: ["start", "--", "tmux", "new-session", "-A", "-s", sessionName],
      };
    case "iterm":
    case "terminal": {
      // Both use AppleScript, but iTerm is preferred
      const app = terminal === "iterm" ? "iTerm" : "Terminal";
      const script = `tell application "${app}"
  activate
  tell current window
    create tab with default profile
    tell current session
      write text "tmux new-session -A -s ${sessionName}"
    end tell
  end tell
end tell`;

      return {
        command: "osascript",
        args: ["-e", script],
      };
    }
    case "kitty":
      return {
        command: "kitty",
        args: ["--", "tmux", "new-session", "-A", "-s", sessionName],
      };
    case "alacritty":
      return {
        command: "alacritty",
        args: ["-e", "tmux", "new-session", "-A", "-s", sessionName],
      };
    default:
      // Unknown terminal, try generic approach
      return {
        command: terminal,
        args: ["-e", "tmux", "new-session", "-A", "-s", sessionName],
      };
  }
}
