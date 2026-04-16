import type { PostData } from "./mattermost.js";

interface StoredMessage {
  post: PostData;
  timestamp: number;
  channelName?: string;
}

const MAX_MESSAGES = 100;
const messages: StoredMessage[] = [];

export function trackMessage(post: PostData) {
  messages.unshift({
    post,
    timestamp: Date.now(),
  });

  // Keep only the last MAX_MESSAGES
  if (messages.length > MAX_MESSAGES) {
    messages.splice(MAX_MESSAGES);
  }
}

export function getRecentMessages(limit = 50): StoredMessage[] {
  return messages.slice(0, limit);
}

export function getMessagesByChannel(channelId: string, limit = 20): StoredMessage[] {
  return messages
    .filter((m) => m.post.channel_id === channelId)
    .slice(0, limit);
}

export function getMessagesByThread(threadId: string, limit = 20): StoredMessage[] {
  return messages
    .filter((m) => {
      const rootId = m.post.root_id || m.post.id;
      return rootId === threadId;
    })
    .slice(0, limit);
}
