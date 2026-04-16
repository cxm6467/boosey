import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { ModelSpec } from "./models.js";
import { getProvider } from "./providers.js";

export interface RunOptions {
  prompt: string;
  model: ModelSpec;
  /** claude --resume session ID for conversation continuity */
  resumeSessionId?: string;
  cwd?: string;
  /** Called with each text chunk as it arrives */
  onChunk: (text: string) => void;
  /** Called when the run completes successfully */
  onDone: (result: RunResult) => void;
  /** Called on fatal error */
  onError: (err: Error) => void;
}

export interface RunResult {
  fullText: string;
  sessionId?: string;
  costUsd?: number;
}

/** Abort handle returned by runModel */
export type AbortFn = () => void;

/**
 * Spawn the appropriate CLI for the given model and stream the response.
 * Returns an abort function that kills the child process.
 */
export function runModel(opts: RunOptions): AbortFn {
  const provider = getProvider(opts.model.provider);

  // Special case: Ollama uses direct API calls instead of CLI
  if (provider.id === "ollama") {
    return runOllamaModel(opts);
  }

  let cmd: string;
  let args: string[];

  if (provider.cli === "claude") {
    cmd = "claude";
    args = [
      "--print",
      "--verbose",
      "--output-format", "stream-json",
      "--include-partial-messages",
      "--model", opts.model.modelId,
    ];
    if (opts.resumeSessionId) {
      args.push("--resume", opts.resumeSessionId);
    }
    // Prompt goes to stdin for claude
  } else {
    // opencode — flags will be confirmed once CLI stabilises
    // model is passed as provider/id, e.g. "google/gemini-2.0-flash"
    cmd = "opencode";
    args = ["run", "--model", opts.model.opencodeModel];
  }

  const child = spawn(cmd, args, {
    cwd: opts.cwd ?? process.cwd(),
    stdio: ["pipe", "pipe", "pipe"],
    env: buildEnv(opts.model),
  });

  // Send prompt via stdin for claude; opencode reads it as an arg
  if (provider.cli === "claude") {
    child.stdin.write(opts.prompt);
    child.stdin.end();
  }

  let fullText = "";
  let sessionId: string | undefined;
  let costUsd: number | undefined;
  let errored = false;

  const rl = createInterface({ input: child.stdout });

  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }

    if (msg.type === "system" && (msg as { session_id?: string }).session_id) {
      sessionId = (msg as { session_id: string }).session_id;
    }

    if (msg.type === "assistant") {
      const content = (msg as { message?: { content?: Array<{ type: string; text?: string }> } }).message?.content ?? [];
      for (const block of content) {
        if (block.type === "text" && block.text) {
          const delta = block.text.slice(fullText.length);
          if (delta) {
            fullText = block.text;
            opts.onChunk(delta);
          }
        }
      }
    }

    if (msg.type === "result") {
      const r = msg as { session_id?: string; total_cost_usd?: number; result?: string };
      if (r.session_id) sessionId = r.session_id;
      if (r.total_cost_usd) costUsd = r.total_cost_usd;
      // result field holds the final plain-text answer
      if (r.result && r.result.length > fullText.length) {
        fullText = r.result;
      }
    }
  });

  const stderrChunks: string[] = [];
  child.stderr.on("data", (d) => stderrChunks.push(d.toString()));

  child.on("close", (code) => {
    if (errored) return;
    if (code !== 0) {
      opts.onError(new Error(`${cmd} exited ${code}: ${stderrChunks.join("")}`));
    } else {
      opts.onDone({ fullText, sessionId, costUsd });
    }
  });

  child.on("error", (err) => {
    errored = true;
    opts.onError(err);
  });

  return () => {
    errored = true;
    child.kill("SIGTERM");
  };
}

/**
 * Run a model using Ollama's HTTP API.
 * Ollama doesn't have a CLI in the same sense as Claude; it's an HTTP server.
 */
function runOllamaModel(opts: RunOptions): AbortFn {
  const ollamaUrl = process.env.OLLAMA_HOST || "http://localhost:11434";
  const abortController = new AbortController();
  let errored = false;

  (async () => {
    try {
      const response = await fetch(`${ollamaUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: opts.model.modelId,
          prompt: opts.prompt,
          stream: true,
        }),
        signal: abortController.signal,
      });

      if (!response.ok) {
        throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
      }

      if (!response.body) {
        throw new Error("No response body from Ollama");
      }

      let fullText = "";
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n").filter((l) => l.trim());

        for (const line of lines) {
          try {
            const data = JSON.parse(line);
            if (data.response) {
              fullText += data.response;
              opts.onChunk(data.response);
            }
            if (data.done) {
              // Ollama doesn't provide session IDs or cost tracking
              opts.onDone({ fullText, sessionId: undefined, costUsd: undefined });
              return;
            }
          } catch (e) {
            // Skip malformed JSON lines
          }
        }
      }

      opts.onDone({ fullText, sessionId: undefined, costUsd: undefined });
    } catch (err) {
      if (!errored) {
        opts.onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  })();

  return () => {
    errored = true;
    abortController.abort();
  };
}

/** Inject the right API key env var for the chosen provider */
function buildEnv(model: ModelSpec): NodeJS.ProcessEnv {
  const provider = getProvider(model.provider);
  if (!provider.envKey) return process.env;
  const key = process.env[provider.envKey];
  if (!key) return process.env;
  return { ...process.env, [provider.envKey]: key };
}
