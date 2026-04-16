export type CommandType =
  | "!help"
  | "!stop"
  | "!sessions"
  | "!stats"
  | "!model"
  | "!cd"
  | "message";

export interface ParsedCommand {
  type: CommandType;
  /** Everything after the command keyword */
  args: string;
  /** Original unmodified message */
  raw: string;
}

export function parseCommand(message: string): ParsedCommand {
  const trimmed = message.trim();
  if (trimmed.startsWith("!")) {
    const spaceIdx = trimmed.indexOf(" ");
    const keyword = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
    const args = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim();
    const type = keyword as CommandType;
    const known: CommandType[] = ["!help", "!stop", "!sessions", "!stats", "!model", "!cd"];
    return {
      type: known.includes(type) ? type : "message",
      args,
      raw: trimmed,
    };
  }
  return { type: "message", args: trimmed, raw: trimmed };
}
