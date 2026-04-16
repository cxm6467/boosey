import { ModelSpec, resolveModel, ALIASES } from "./models.js";

export interface Config {
  mattermostUrl: string;
  mattermostToken: string;
  botUserId: string;
  listenChannelIds: string[];
  claudeWorkDir: string;
  defaultModel: ModelSpec;
  requirePermissions: boolean;
  updateThreadSummary: boolean;
  archiveAfterDays: number;
}

export function loadConfig(): Config {
  const required = {
    MATTERMOST_URL: process.env.MATTERMOST_URL,
    MATTERMOST_TOKEN: process.env.MATTERMOST_TOKEN,
    MATTERMOST_BOT_USER_ID: process.env.MATTERMOST_BOT_USER_ID,
  };

  for (const [key, val] of Object.entries(required)) {
    if (!val) throw new Error(`Missing required env var: ${key}`);
  }

  const defaultModelInput = process.env.CLAUDE_DEFAULT_MODEL ?? "sonnet";
  const defaultModel = resolveModel(defaultModelInput) ?? ALIASES.sonnet;

  const archiveAfterDays = parseInt(process.env.ARCHIVE_AFTER_DAYS ?? "7", 10);

  return {
    mattermostUrl: required.MATTERMOST_URL!.replace(/\/$/, ""),
    mattermostToken: required.MATTERMOST_TOKEN!,
    botUserId: required.MATTERMOST_BOT_USER_ID!,
    listenChannelIds: (process.env.LISTEN_CHANNEL_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    claudeWorkDir: process.env.CLAUDE_WORK_DIR ?? process.cwd(),
    defaultModel,
    requirePermissions: process.env.REQUIRE_PERMISSIONS === "true",
    updateThreadSummary: process.env.UPDATE_THREAD_SUMMARY !== "false", // Enabled by default
    archiveAfterDays: Number.isNaN(archiveAfterDays) ? 7 : archiveAfterDays,
  };
}
