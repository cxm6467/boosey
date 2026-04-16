import { spawn, type ChildProcess } from "node:child_process";
import { log, t } from "./theme.js";
import type { ModelSpec } from "./models.js";

export interface AiderCallbacks {
  onChunk: (text: string) => Promise<void>;
  onDone: (result: { fullText: string }) => Promise<void>;
  onError: (error: Error) => Promise<void>;
}

export interface AiderOptions {
  prompt: string;
  files?: string[];
  model: ModelSpec;
  cwd: string;
}

export type AiderAbortFn = () => void;

/**
 * Spawn aider subprocess and stream its output.
 * Aider runs in --yes mode to avoid interactive prompts.
 */
export function runAider(options: AiderOptions, callbacks: AiderCallbacks): AiderAbortFn {
  const { prompt, files = [], model, cwd } = options;
  const { onChunk, onDone, onError } = callbacks;

  const args = [
    "--model", model.opencodeModel,
    "--message", prompt,
    "--yes", // Auto-accept changes
    "--no-auto-commits", // Don't auto-commit (user can do it manually)
    ...files,
  ];

  log.info(`[aider] spawning: aider ${args.join(" ")}`);

  const proc: ChildProcess = spawn("aider", args, {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });

  let accumulated = "";
  let killed = false;

  const abortFn = () => {
    if (killed) return;
    killed = true;
    proc.kill("SIGTERM");
  };

  // Stdout
  proc.stdout?.setEncoding("utf8");
  proc.stdout?.on("data", (chunk: string) => {
    accumulated += chunk;
    onChunk(chunk).catch((err) => log.error("[aider] chunk handler error:", err));
  });

  // Stderr
  proc.stderr?.setEncoding("utf8");
  proc.stderr?.on("data", (chunk: string) => {
    log.muted(`[aider stderr] ${chunk.trim()}`);
  });

  // Exit
  proc.on("close", (code) => {
    if (killed) {
      log.warn(`[aider] killed`);
      onError(new Error("Aider process was killed")).catch(() => {});
      return;
    }

    if (code === 0) {
      log.success(`[aider] completed`);
      onDone({ fullText: accumulated }).catch((err) => log.error("[aider] done handler error:", err));
    } else {
      log.error(`[aider] exited with code ${code}`);
      onError(new Error(`Aider exited with code ${code}`)).catch(() => {});
    }
  });

  proc.on("error", (err) => {
    log.error(`[aider] spawn error:`, err);
    onError(err).catch(() => {});
  });

  return abortFn;
}
