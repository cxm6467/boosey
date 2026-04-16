# Boosey Unified Workflows

How to use Claude Code, Aider, Paperclip, and Tmux together through Mattermost.

## The Stack

```
┌─────────────────────────────────────────────────────┐
│             Mattermost (Control Plane)              │
│  Where you orchestrate everything via chat          │
└───────────────────────┬─────────────────────────────┘
                        │
         ┌──────────────┼──────────────┐
         │              │              │
         ↓              ↓              ↓
   ┌─────────┐    ┌─────────┐    ┌──────────┐
   │ Claude  │    │  Aider  │    │Paperclip │
   │  Code   │    │         │    │          │
   └────┬────┘    └────┬────┘    └────┬─────┘
        │              │              │
        └──────────────┴──────────────┘
                       │
                       ↓
                  ┌────────┐
                  │  Tmux  │
                  └────────┘
```

## Workflow 1: Feature Development

**1. Explore & Plan (Claude)**
```
You: sonnet analyze src/message-store.ts and suggest how to add search
Claude: [analyzes code, suggests indexing approach, shows implementation strategy]
```

**2. Implement (Aider)**
```
You: !aider src/message-store.ts: implement the search function Claude suggested
Aider: [automatically edits the file, adds search function]
```

**3. Share Results (Paperclip - future)**
```
You: !paste src/message-store.ts
Paperclip: [shares the updated code to chat]
```

**4. Monitor (Tmux via Dashboard)**
- Open http://localhost:3141
- See all active sessions
- View real-time output
- Attach to any session

## Workflow 2: Bug Investigation

**1. Ask Claude to investigate**
```
You: opus the bot crashes when users send empty messages, find the bug
Claude: [reads code, finds issue in src/index.ts line 138]
```

**2. Fix with Aider**
```
You: !aider src/index.ts: add null check before processing message
Aider: [adds the fix]
```

**3. Test with Claude**
```
You: sonnet review the fix and suggest edge cases to test
Claude: [suggests test scenarios]
```

## Workflow 3: Refactoring

**1. Get refactoring plan**
```
You: haiku how should I refactor the streaming logic to reduce duplication?
Claude: [suggests extracting a StreamingResponseHandler class]
```

**2. Execute refactor**
```
You: !aider src/index.ts src/aider-runner.ts: extract StreamingResponseHandler
Aider: [performs the refactoring]
```

**3. Verify**
```
You: sonnet check if the refactoring broke anything
Claude: [analyzes changes, runs mental tests]
```

## Workflow 4: Learning

**1. Understand existing code**
```
You: gemini explain how the tmux session management works
Claude: [explains src/tmux.ts in detail]
```

**2. Make improvements based on learning**
```
You: !aider src/tmux.ts: add session name validation
Aider: [implements validation]
```

## Tool Comparison

| Tool | Best For | Speed | Cost | Interactive |
|------|----------|-------|------|-------------|
| **Claude Code** | Planning, exploration, learning | Slower | $$$ | Yes |
| **Aider** | Quick edits, refactors | Fast | $ | Auto |
| **Paperclip** | Sharing code snippets | Instant | Free | No |
| **Tmux** | Session management | Instant | Free | Yes |

## When to Use What

### Use Claude Code when:
- You need to understand how something works
- Planning architecture or approach
- Asking "why" or "how" questions
- Exploring multiple files
- Need context-aware suggestions

### Use Aider when:
- You know exactly what to change
- Implementing a clear spec
- Quick refactors (rename, extract, move)
- Applying a pattern across files
- "Just do it" tasks

### Use Paperclip when:
- Sharing code in chat
- Creating snippets for documentation
- Quick code reviews
- Pasting to external tools

### Use Tmux when:
- Need to see raw output
- Debugging subprocess issues
- Want full terminal access
- Managing multiple sessions

## Advanced: Chain Commands

```
You: sonnet suggest how to add rate limiting

[Claude explains approach]

You: !aider src/mattermost.ts: implement the rate limiter

[Aider adds it]

You: opus test the rate limiter with edge cases

[Claude thinks through test scenarios]

You: !cd /Users/cmarasco/dev/boosey/test
You: sonnet write integration tests for the rate limiter

[Claude creates test file]
```

## Model Selection for Each Tool

### Claude (via Boosey)
```
opus <task>     - Complex reasoning, architecture
sonnet <task>   - Balanced (default)
haiku <task>    - Fast, simple questions
gemini <task>   - Alternative perspective
```

### Aider (via !aider)
Uses the current session's model, or specify:
```
!aider src/file.ts: <prompt>
```

## Tips

1. **Start with Claude for planning** - Get the approach right first
2. **Use Aider for execution** - Let it make the changes
3. **Return to Claude for verification** - Catch edge cases
4. **Check dashboard** - Monitor all sessions
5. **Use !stop** - Cancel any long-running task

## Example Full Session

```
# Start in Mattermost thread

1. You: opus I need to add authentication to the dashboard
   Claude: [explains JWT approach, session management, security considerations]

2. You: !aider src/dashboard/server.ts: add JWT auth middleware
   Aider: [adds middleware]

3. You: sonnet review the security of this implementation
   Claude: [finds issue with token expiry]

4. You: !aider src/dashboard/server.ts: add 1-hour token expiry
   Aider: [fixes it]

5. You: !sessions
   Boosey: [shows all active work]

6. [Open dashboard to see real-time progress]

7. You: haiku write a quick test for the auth
   Claude: [creates test file]

8. !cd /Users/cmarasco/dev/boosey
9. You: npm test
   [Tests pass]

10. Done!
```

## Paperclip Integration (Future)

Once Paperclip is integrated:
```
You: !paste          # Show recent clipboard/code
You: !paste copy     # Copy to system clipboard
You: !paste share    # Share to Mattermost
```

## Dashboard Features

http://localhost:3141

- **Sessions tab**: All AI sessions (Claude + Aider)
- **Messages tab**: Live Mattermost activity
- **Pane preview**: See tmux output without attaching
- **Attach button**: Jump into any session

## Configuration

Each tool respects the session's context:
- **Model**: Set per thread, persists
- **Working directory**: `!cd` changes it for the thread
- **Cost tracking**: Accumulated per session
