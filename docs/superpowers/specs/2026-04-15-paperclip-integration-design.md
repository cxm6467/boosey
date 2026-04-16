# Paperclip Integration Design

**Date:** 2026-04-15
**Status:** Approved

## Goal

Register Boosey as a managed agent inside [Paperclip](https://github.com/paperclipai/paperclip) so that Paperclip can assign tasks to it, control its lifecycle, and track per-agent costs and budgets. Mattermost-driven usage continues to work unchanged.

---

## Architecture Overview

```
Mattermost ──► Boosey (existing Mattermost handler)
                  │
                  ▼
         HTTP Sidecar API ◄──── Paperclip Adapter Plugin
                  │                       │
                  ▼                       ▼
            runner.ts              Paperclip Server
         (claude/opencode)    (task queue, budget, audit log)
```

Two additions to the existing system:

1. **Boosey HTTP sidecar** — a small Hono route group mounted on the existing dashboard server. Accepts task execution requests from Paperclip, delegates to the existing `runModel()` in `runner.ts`, and streams results back as NDJSON.

2. **`boosey-sidecar` Paperclip adapter plugin** — a standalone package in `packages/paperclip-adapter/` inside this repo. Loaded into Paperclip via `~/.paperclip/adapter-plugins.json`. Implements Paperclip's adapter interface (`execute`, `listModels`, `testEnvironment`).

---

## Section 1 — Boosey HTTP Sidecar API

Added as a new route group to `src/dashboard/server.ts`. Shares the existing Hono server on `DASHBOARD_PORT` (default 3141).

### Authentication

All sidecar routes require a bearer token matching `BOOSEY_API_KEY` env var. Requests without a valid token receive `401 Unauthorized`.

### Endpoints

#### `POST /api/execute`

Accepts a task from Paperclip and runs it through `runModel()`.

**Request body:**
```json
{
  "runId": "string",
  "prompt": "string",
  "model": "string",
  "sessionId": "string (optional)",
  "cwd": "string (optional)",
  "mattermostChannel": "string (optional)"
}
```

- `model` — any model string accepted by `extractModel()`, e.g. `"claude-sonnet-4-6"`
- `sessionId` — forwarded as `--resume` to maintain conversation continuity across Paperclip runs
- `mattermostChannel` — if provided, Boosey posts the response into that Mattermost channel as a new root post (no thread ID needed from Paperclip); if omitted, response only flows back to Paperclip

**Response:** NDJSON stream (one JSON object per line)
```
{ "type": "chunk", "text": "..." }
{ "type": "done",  "sessionId": "...", "costUsd": 0.0012, "fullText": "..." }
{ "type": "error", "message": "..." }
```

#### `GET /api/health`

**Response:**
```json
{ "status": "ok", "sessions": 3, "activeRuns": 1 }
```

#### `GET /api/models`

**Response:**
```json
{ "models": ["anthropic/claude-sonnet-4-6", "google/gemini-2.0-flash", ...] }
```
Lists all models from `availableProviders()`.

---

## Section 2 — Paperclip Adapter Plugin

### Location

```
packages/paperclip-adapter/
  src/
    index.ts              ← type, label, models, agentConfigurationDoc
    server/
      execute.ts          ← POST /api/execute, reads NDJSON stream
      test.ts             ← GET /api/health
      models.ts           ← GET /api/models
      index.ts
  package.json
  tsconfig.json
```

### Adapter type

`boosey_sidecar`

### Agent config fields (set in Paperclip UI when creating a Boosey agent)

| Field | Required | Default | Description |
|---|---|---|---|
| `url` | yes | — | Boosey sidecar base URL, e.g. `http://localhost:3141` |
| `apiKey` | yes | — | Matches `BOOSEY_API_KEY` in Boosey |
| `cwd` | no | — | Default working directory for runs |
| `mattermostChannel` | no | — | Channel ID to mirror responses into |
| `timeoutSec` | no | 120 | HTTP timeout for execute calls |

### Execute flow

1. Paperclip calls `execute(context)` with the task prompt and agent config
2. Adapter checks budget — Paperclip enforces hard-stop before calling `execute()`; no changes needed in Boosey
3. Adapter POSTs to `{url}/api/execute` with `Authorization: Bearer {apiKey}`
4. Reads NDJSON stream; calls `context.onChunk(text)` for each `chunk` event
5. On `done` event: returns `{ fullText, sessionId, costUsd }` to Paperclip
6. Paperclip records cost, logs activity, closes the run

### Registration

After building the adapter package, register it in `~/.paperclip/adapter-plugins.json`:

```json
{
  "adapters": [
    { "path": "/path/to/boosey/packages/paperclip-adapter" }
  ]
}
```

---

## Section 3 — Error Handling

| Scenario | Behavior |
|---|---|
| Sidecar unreachable | Adapter returns `"boosey sidecar not reachable at {url}"`; Paperclip marks run failed |
| Wrong `apiKey` | Sidecar returns `401`; adapter surfaces as fatal error |
| Run timeout | Adapter closes HTTP connection; Boosey's abort mechanism kills the child process |
| Paperclip budget exceeded | Paperclip blocks `execute()` before it reaches the adapter; no Boosey changes needed |
| Sidecar busy (Mattermost run in progress) | Sidecar accepts the request; it is a separate code path from the Mattermost handler |

---

## Section 4 — Testing

- **Unit:** Sidecar route handler tested with Hono's test utilities (mock `runModel`)
- **Integration:** Adapter `execute()` tested against a running Boosey sidecar with a stubbed `runModel`
- **Manual smoke:**
  1. Start Boosey with `BOOSEY_API_KEY` set
  2. Register adapter in `~/.paperclip/adapter-plugins.json`
  3. Start Paperclip, create a "Boosey" agent with the adapter
  4. Assign a task in Paperclip UI
  5. Verify cost appears in Paperclip's agent dashboard
  6. If `mattermostChannel` is set, verify message appears in Mattermost

---

## New Environment Variables

| Var | Where | Purpose |
|---|---|---|
| `BOOSEY_API_KEY` | Boosey `.env` | Shared secret protecting sidecar routes |

---

## Files Changed / Created

| Path | Change |
|---|---|
| `src/dashboard/server.ts` | Add sidecar route group + auth middleware |
| `packages/paperclip-adapter/` | New adapter package |
| `.env.example` | Add `BOOSEY_API_KEY` entry |
