import { log, t } from "./theme.js";

type CleanupFn = () => Promise<void> | void;

const cleanupFns: CleanupFn[] = [];

export function onShutdown(fn: CleanupFn): void {
  cleanupFns.push(fn);
}

async function shutdown(signal: string): Promise<void> {
  console.log(); // newline after ^C
  log.warn(`Received ${t.bold(signal)} — shutting down…`);

  const results = await Promise.allSettled(cleanupFns.map((fn) => fn()));
  for (const r of results) {
    if (r.status === "rejected") log.error("Cleanup error:", r.reason);
  }

  log.muted("Goodbye.");
  process.exit(0);
}

export function registerShutdownHandlers(): void {
  process.once("SIGINT",  () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGHUP",  () => shutdown("SIGHUP"));
}
