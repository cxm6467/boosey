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

export type MessageHandler = (post: PostData) => void;

export class MattermostClient {
  private ws: WebSocket | null = null;
  private seqCounter = 1;
  private handlers: MessageHandler[] = [];
  private reconnectDelay = 5000;

  constructor(private config: Config) {}

  onMessage(handler: MessageHandler) {
    this.handlers.push(handler);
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
    if (msg.event !== "posted") return;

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

  private send(data: unknown) {
    this.ws?.send(JSON.stringify(data));
  }
}
