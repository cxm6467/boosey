import WebSocket from "ws";
import { Config } from "./config.js";

export interface MattermostMessage {
  event: string;
  data: Record<string, unknown>;
  broadcast: {
    channel_id: string;
    team_id: string;
    user_id: string;
  };
  seq: number;
}

export interface PostData {
  id: string;
  channel_id: string;
  user_id: string;
  root_id: string;
  message: string;
  create_at: number;
}

export interface ReactionData {
  user_id: string;
  post_id: string;
  emoji_name: string;
  create_at: number;
}

export type MessageHandler = (post: PostData) => void;
export type ReactionHandler = (reaction: ReactionData) => void;

export class MattermostClient {
  private ws: WebSocket | null = null;
  private seqCounter = 1;
  private handlers: MessageHandler[] = [];
  private reactionHandlers: ReactionHandler[] = [];
  private reconnectDelay = 5000;

  constructor(private config: Config) {}

  onMessage(handler: MessageHandler) {
    this.handlers.push(handler);
  }

  onReaction(handler: ReactionHandler): () => void {
    this.reactionHandlers.push(handler);
    // Return cleanup function
    return () => {
      const index = this.reactionHandlers.indexOf(handler);
      if (index > -1) {
        this.reactionHandlers.splice(index, 1);
      }
    };
  }

  connect() {
    const wsUrl = this.config.mattermostUrl
      .replace(/^https/, "wss")
      .replace(/^http/, "ws");

    console.log(`[mattermost] connecting to ${wsUrl}`);
    this.ws = new WebSocket(`${wsUrl}/api/v4/websocket`);

    this.ws.on("open", () => {
      console.log("[mattermost] connected");
      this.authenticate();
    });

    this.ws.on("message", (raw) => {
      try {
        const msg: MattermostMessage = JSON.parse(raw.toString());
        this.handleEvent(msg);
      } catch {
        // ignore malformed messages
      }
    });

    this.ws.on("close", () => {
      console.log(`[mattermost] disconnected — reconnecting in ${this.reconnectDelay}ms`);
      setTimeout(() => this.connect(), this.reconnectDelay);
    });

    this.ws.on("error", (err) => {
      console.error("[mattermost] ws error:", err.message);
    });
  }

  private authenticate() {
    this.send({
      seq: this.seqCounter++,
      action: "authentication_challenge",
      data: { token: this.config.mattermostToken },
    });
  }

  private handleEvent(msg: MattermostMessage) {
    // Handle posted events
    if (msg.event === "posted") {
      const postJson = msg.data.post as string;
      if (!postJson) return;

      let post: PostData;
      try {
        post = JSON.parse(postJson);
      } catch {
        return;
      }

      // Skip our own messages
      if (post.user_id === this.config.botUserId) return;

      // Only handle channels we're listening to (if configured)
      if (
        this.config.listenChannelIds.length > 0 &&
        !this.config.listenChannelIds.includes(post.channel_id)
      ) {
        return;
      }

      for (const handler of this.handlers) {
        handler(post);
      }
    }

    // Handle reaction_added events
    if (msg.event === "reaction_added") {
      const reactionJson = msg.data.reaction as string;
      if (!reactionJson) return;

      let reaction: ReactionData;
      try {
        reaction = JSON.parse(reactionJson);
      } catch {
        return;
      }

      for (const handler of this.reactionHandlers) {
        handler(reaction);
      }
    }
  }

  async postMessage(channelId: string, message: string, rootId?: string): Promise<string> {
    const body: Record<string, string> = {
      channel_id: channelId,
      message,
    };
    if (rootId) body.root_id = rootId;

    const res = await fetch(`${this.config.mattermostUrl}/api/v4/posts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.mattermostToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`Post failed: ${res.status} ${await res.text()}`);
    const data = (await res.json()) as { id: string };
    return data.id;
  }

  async updatePost(postId: string, message: string): Promise<void> {
    const res = await fetch(`${this.config.mattermostUrl}/api/v4/posts/${postId}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${this.config.mattermostToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: postId, message }),
    });

    if (!res.ok) throw new Error(`Update failed: ${res.status} ${await res.text()}`);
  }

  async sendTyping(channelId: string, parentId?: string): Promise<void> {
    const body: Record<string, string> = { channel_id: channelId };
    if (parentId) body.parent_id = parentId;

    const res = await fetch(`${this.config.mattermostUrl}/api/v4/users/me/typing`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.mattermostToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`Typing indicator failed: ${res.status}`);
  }

  async addReaction(postId: string, emojiName: string): Promise<void> {
    const body = {
      user_id: this.config.botUserId,
      post_id: postId,
      emoji_name: emojiName,
    };

    const res = await fetch(`${this.config.mattermostUrl}/api/v4/reactions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.mattermostToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`Add reaction failed: ${res.status}`);
  }

  async getUser(userId: string): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.config.mattermostUrl}/api/v4/users/${userId}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.config.mattermostToken}`,
      },
    });

    if (!res.ok) throw new Error(`Get user failed: ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  }

  async getPost(postId: string): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.config.mattermostUrl}/api/v4/posts/${postId}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.config.mattermostToken}`,
      },
    });

    if (!res.ok) throw new Error(`Get post failed: ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  }

  private send(data: unknown) {
    this.ws?.send(JSON.stringify(data));
  }
}
