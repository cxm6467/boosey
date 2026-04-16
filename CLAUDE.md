# Boosey

TypeScript Mattermost bot bridging chat to Claude/multi-provider AI, with a Hono dashboard and tmux session management.

## Running commands

Always prefix Node/npm/npx commands with `mise exec --`:

```bash
mise exec -- npm run typecheck
mise exec -- npm run dev
mise exec -- npx tsx src/some-script.ts
```

## Project structure

- `src/index.ts` — entry point, message routing, bot commands
- `src/mattermost.ts` — WebSocket client + REST (post/update)
- `src/runner.ts` — spawns claude/opencode subprocess, streams stdout
- `src/session-store.ts` — per-thread state, persists to `~/.config/boosey/sessions.json`
- `src/models.ts` — `@alias` / `@provider/model` extraction
- `src/providers.ts` — provider definitions, CLI routing (claude vs opencode)
- `src/tmux.ts` — tmux session management (one session per Mattermost thread)
- `src/theme.ts` — chalk logging with colorblind-safe modes (`COLOR_MODE` env)
- `src/dashboard/server.ts` — Hono HTTP server, SSE, pane preview API
- `src/dashboard/public/` — dashboard UI (vanilla JS, dark theme)

## Key env vars

See `.env.example` for the full list. Critical ones:
- `MATTERMOST_URL`, `MATTERMOST_TOKEN`, `MATTERMOST_BOT_USER_ID`
- `ANTHROPIC_API_KEY` (and others for non-Anthropic providers)
- `CLAUDE_DEFAULT_MODEL` — alias or `provider/model` (default: `sonnet`)
- `COLOR_MODE` — `full` | `deuteranopia` | `protanopia` | `monochrome` | `none`
- `DASHBOARD_PORT` — default `3141`
- `TERMINAL` — terminal emulator for tmux attach (default: `alacritty`)

## Claude CLI flags

When spawning claude in `runner.ts`, use `--print --verbose --output-format stream-json --include-partial-messages`.
`--verbose` is required when using `stream-json`.
