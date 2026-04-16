import type { MattermostClient } from "./mattermost.js";
import type { SessionState } from "./session-store.js";
import type { Config } from "./config.js";
import { log, t } from "./theme.js";

/**
 * Update the bot's reply post with session summary information.
 * Shows: model, turns, total cost
 *
 * Note: Can't update thread root (user's post) due to permissions,
 * so we append summary to the bot's reply instead.
 */
export async function updateThreadSummary(
  client: MattermostClient,
  session: SessionState,
  replyPostId: string,
  config: Config,
): Promise<void> {
  try {
    // Get the bot's reply post
    const post = await client.getPost(replyPostId);
    const originalMessage = typeof post.message === "string" ? post.message : "";

    // Check if this post belongs to the bot
    if (post.user_id !== config.botUserId) {
      log.muted(`[thread] skipping summary update (not bot's post)`);
      return;
    }

    // Remove any existing summary footer
    const cleanMessage = originalMessage.replace(/\n\n---\n📊.*$/s, "");

    // Build summary line
    const summary = buildSummary(session);

    // Append summary as footer
    const updatedMessage = `${cleanMessage}\n\n---\n${summary}`;

    // Update the post
    await client.updatePost(replyPostId, updatedMessage);

    log.muted(`[thread] updated summary for ${session.threadRootId.slice(0, 8)}`);
  } catch (err) {
    log.error(`[thread] failed to update summary:`, err);
  }
}

function buildSummary(session: SessionState): string {
  const model = session.model.opencodeModel;
  const cost = `$${session.totalCostUsd.toFixed(4)}`;
  const turns = session.turns;

  return `📊 **${model}** · ${turns} ${turns === 1 ? "turn" : "turns"} · ${cost}`;
}

/**
 * Get the original user message without our summary.
 */
export async function getOriginalMessage(
  client: MattermostClient,
  postId: string,
): Promise<string> {
  try {
    const post = await client.getPost(postId);
    const message = typeof post.message === "string" ? post.message : "";
    // Remove our summary prefix if present
    return message.replace(/^📊.*?\n\n/s, "");
  } catch (err) {
    log.error(`[thread] failed to get original message:`, err);
    return "";
  }
}
