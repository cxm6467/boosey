import { MattermostClient } from "./mattermost.js";
import { log, t } from "./theme.js";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

interface PermissionRequest {
  toolName: string;
  input: Record<string, unknown>;
  threadId: string;
  channelId: string;
}

const APPROVE_REACTIONS = ["thumbsup", "white_check_mark", "+1"];
const DENY_REACTIONS = ["thumbsdown", "-1"];
const ALWAYS_ALLOW_REACTION = "white_check_mark"; // ✅ = always allow

// In-memory store of always-allowed tools (could persist to file later)
const alwaysAllowedTools = new Set<string>();

export async function requestPermission(
  client: MattermostClient,
  request: PermissionRequest,
): Promise<{ approved: boolean; alwaysAllow: boolean }> {
  const { toolName, input, threadId, channelId } = request;

  // Check if tool is already always-allowed
  if (alwaysAllowedTools.has(toolName)) {
    log.info(`[permission] ${t.accent(toolName)} auto-approved (always allowed)`);
    return { approved: true, alwaysAllow: true };
  }

  // Format the permission request
  const inputPreview = formatToolInput(toolName, input);
  const message = [
    `🔒 **Permission Request**`,
    ``,
    `Tool: \`${toolName}\``,
    ``,
    inputPreview,
    ``,
    `React with:`,
    `👍 to approve (this time only)`,
    `✅ to approve and **always allow** \`${toolName}\``,
    `👎 to deny`,
  ].join("\n");

  // Post permission request
  let postId: string;
  try {
    postId = await client.postMessage(channelId, message, threadId);
    log.info(`[permission] ${t.accent(toolName)} awaiting approval in post ${postId.slice(0, 8)}`);

    // Add reaction options to make it obvious what to do
    await client.addReaction(postId, "thumbsup");
    await client.addReaction(postId, "white_check_mark");
    await client.addReaction(postId, "thumbsdown");
  } catch (err) {
    log.error(`[permission] failed to post request:`, err);
    return { approved: false, alwaysAllow: false };
  }

  // Wait for reaction from system admin
  const timeoutMs = 60000; // 60 seconds
  const result = await waitForAdminReaction(client, postId, timeoutMs);

  // Clean up permission post
  try {
    // Could delete the post here, or update it with the decision
    await client.updatePost(
      postId,
      message + `\n\n_${result.approved ? "✅ Approved" : "❌ Denied"}_`,
    );
  } catch (err) {
    log.error(`[permission] failed to update post:`, err);
  }

  // If always allow, persist it
  if (result.alwaysAllow) {
    alwaysAllowedTools.add(toolName);
    log.info(`[permission] ${t.accent(toolName)} added to always-allowed list`);
  }

  return result;
}

async function waitForAdminReaction(
  client: MattermostClient,
  postId: string,
  timeoutMs: number,
): Promise<{ approved: boolean; alwaysAllow: boolean }> {
  return new Promise((resolve) => {
    let resolved = false;
    let cleanup: (() => void) | null = null;

    const finish = (result: { approved: boolean; alwaysAllow: boolean }) => {
      if (resolved) return;
      resolved = true;
      clearTimeout(timeoutHandle);
      if (cleanup) cleanup();
      resolve(result);
    };

    const timeoutHandle = setTimeout(() => {
      log.warn(`[permission] timed out waiting for approval`);
      finish({ approved: false, alwaysAllow: false });
    }, timeoutMs);

    const reactionHandler = async (reaction: { user_id: string; post_id: string; emoji_name: string }) => {
      // Only handle reactions on our permission post
      if (reaction.post_id !== postId) return;
      if (resolved) return;

      // Check if reactor is a system admin
      const isAdmin = await isSystemAdmin(client, reaction.user_id);
      if (!isAdmin) {
        log.muted(`[permission] ${reaction.user_id.slice(0, 8)} is not system admin, ignoring reaction`);
        return;
      }

      // Process the reaction
      const emoji = reaction.emoji_name;

      if (APPROVE_REACTIONS.includes(emoji)) {
        const alwaysAllow = emoji === ALWAYS_ALLOW_REACTION;
        log.info(`[permission] ${t.accent("approved")} by system admin ${reaction.user_id.slice(0, 8)}${alwaysAllow ? " (always allow)" : ""}`);
        finish({ approved: true, alwaysAllow });
      } else if (DENY_REACTIONS.includes(emoji)) {
        log.warn(`[permission] ${t.accent("denied")} by system admin ${reaction.user_id.slice(0, 8)}`);
        finish({ approved: false, alwaysAllow: false });
      }
    };

    // Register the reaction handler and store cleanup function
    cleanup = client.onReaction(reactionHandler);
  });
}

async function isSystemAdmin(client: MattermostClient, userId: string): Promise<boolean> {
  try {
    const user = await client.getUser(userId);
    const roles = typeof user.roles === "string" ? user.roles : "";
    return roles.includes("system_admin");
  } catch (err) {
    log.error(`[permission] failed to check user roles:`, err);
    return false;
  }
}

function formatToolInput(toolName: string, input: Record<string, unknown>): string {
  // Format tool input for display
  switch (toolName) {
    case "Bash":
      return `\`\`\`bash\n${String(input.command || "").slice(0, 500)}\n\`\`\``;
    case "Edit":
      return `File: \`${input.file_path}\`\n\`\`\`\n${String(input.new_string || input.content || "").slice(0, 300)}\n\`\`\``;
    case "Write":
      return `File: \`${input.file_path}\`\n\`\`\`\n${String(input.content || "").slice(0, 300)}\n\`\`\``;
    case "Read":
      return `File: \`${input.file_path}\``;
    default:
      return `\`\`\`json\n${JSON.stringify(input, null, 2).slice(0, 500)}\n\`\`\``;
  }
}

export { alwaysAllowedTools };
