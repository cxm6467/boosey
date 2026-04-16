#!/usr/bin/env node
// Dev entry point — runs TypeScript directly via tsx.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const tsx = join(__dirname, "../node_modules/.bin/tsx");
const entry = join(__dirname, "../src/index.ts");

const child = spawn(tsx, ["watch", entry], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
