# Permission System

System admin approval for dangerous operations.

## How It Works

When `REQUIRE_PERMISSIONS=true`, the bot will ask for approval before executing certain tools:

1. Bot posts a permission request in the thread
2. Bot adds reaction options: 👍 ✅ 👎
3. System admin reacts to approve/deny
4. Bot validates reactor is a system admin
5. Bot executes (approved) or cancels (denied)

## Reactions

| Emoji | Action | Description |
|-------|--------|-------------|
| 👍 `:thumbsup:` | Approve once | Allow this one execution |
| ✅ `:white_check_mark:` | Always allow | Approve and remember this tool forever |
| 👎 `:thumbsdown:` | Deny | Block this execution |

## System Admin Check

The bot validates that the reactor has the `system_admin` role in Mattermost:

```typescript
GET /api/v4/users/{user_id}
{
  "roles": "system_admin system_user"
}
```

Only users with `system_admin` in their roles can approve.

## Enable Permissions

In `.env`:
```bash
REQUIRE_PERMISSIONS=true
```

## Example Usage

```typescript
import { requestPermission } from "./permissions.js";

// Before executing a dangerous tool
const result = await requestPermission(client, {
  toolName: "Bash",
  input: { command: "rm -rf /" },
  threadId,
  channelId,
});

if (!result.approved) {
  return "Permission denied by system admin";
}

// Execute the tool
```

## Always-Allowed Tools

When a system admin reacts with ✅, the tool is added to the always-allowed list for the bot's lifetime.

Current always-allowed tools are stored in memory (not persisted across restarts).

## Timeout

Permission requests timeout after 60 seconds and automatically deny.

## Future: Persistent Storage

Currently, always-allowed tools are stored in memory. Future enhancement:

```json
// ~/.config/boosey/allowed-tools.json
{
  "Bash": true,
  "Edit": true,
  "Write": false
}
```

## Security Notes

- ✅ Only system admins can approve
- ✅ WebSocket ensures real-time validation
- ✅ Timeout prevents hanging requests
- ✅ Non-admin reactions are logged but ignored
- ⚠️  Always-allowed list is in-memory only (resets on restart)
