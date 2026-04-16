# Thread Summary Updates

Automatically updates the bot's replies with session information.

## What It Does

After each AI response, the bot updates its **own reply** to show:
- 📊 Model being used
- Number of turns
- Total cost accumulated

## Example

**Your message:**
```
Hello, write me a haiku about integrations
```

**Bot's first response:**
```
APIs entwine,
systems speak in common tongues—
whole greater than sum

$0.0521

---
📊 **anthropic/claude-haiku-4-5** · 1 turn · $0.0521
```

**After second exchange:**
```
APIs entwine,
systems speak in common tongues—
whole greater than sum

$0.0521

---
📊 **anthropic/claude-haiku-4-5** · 2 turns · $0.1042
```

## How It Works

1. User sends message (creates thread)
2. Bot responds with AI
3. Bot updates its **own reply** with summary footer
4. Summary shows cumulative session stats

**Why not update the thread root?** Mattermost permissions prevent the bot from editing user messages, so we append the summary to the bot's replies instead.

## Configuration

**Enabled by default.** To disable:

```bash
# In .env
UPDATE_THREAD_SUMMARY=false
```

## What Gets Updated

The summary shows:
- **Model**: Full provider/model name (e.g., `anthropic/claude-sonnet-4-6`)
- **Turns**: Number of back-and-forth exchanges in this thread
- **Cost**: Running total in USD

## Visual Example

### Thread Detail View
```
caboose 2:22 PM
Hello, write me a haiku about integrations

  boosey BOT 2:22 PM
  APIs entwine,
  systems speak in common tongues—
  whole greater than sum

  $0.0521

  ---
  📊 **anthropic/claude-haiku-4-5** · 1 turn · $0.0521

  caboose 2:23 PM
  Now write one about tmux

  boosey BOT 2:23 PM
  Windows split like thoughts,
  sessions persist through logout—
  chaos contained well

  $0.0521

  ---
  📊 **anthropic/claude-haiku-4-5** · 2 turns · $0.1042
```

## Implementation Details

- Uses `PUT /api/v4/posts/{post_id}` to update the **bot's reply**
- Appends summary as a footer (separated by `---`)
- Replaces previous summary on subsequent updates (prevents duplication)
- Only updates after successful Claude responses (not aider or errors)
- Verifies post ownership before updating (safety check)

## Benefits

1. **Quick Overview**: See session info without scrolling through the thread
2. **Cost Tracking**: Running total shows cumulative cost
3. **Model Awareness**: Reminder of which model is being used
4. **Session Context**: Understand conversation depth (turn count)

## Technical Notes

- Summary format: `---\n📊 **{model}** · {turns} turn(s) · ${cost}`
- Uses regex to remove previous summary: `/\n\n---\n📊.*$/s`
- Fails gracefully if update fails (logs error, doesn't crash)
- Updates happen after `onDone`, so they're asynchronous to response
- Checks `post.user_id === botUserId` before attempting update

## Future Enhancements

Potential additions:
- Show session start time
- Show last activity timestamp
- Add thread description/title
- Show which user started the thread
- Link to dashboard session view
