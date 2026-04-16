# Permission System Demo

## Quick Test

1. **Enable permissions:**
   ```bash
   # In .env
   REQUIRE_PERMISSIONS=true
   ```

2. **Restart the bot:**
   ```bash
   mise exec -- npm run dev
   ```

3. **Add a test command** (this is just a demo - not implemented yet):
   ```typescript
   // In src/index.ts, add to command handling:

   if (cmd.type === "!bash") {
     // Request permission from system admin
     const approved = await requestPermission(client, {
       toolName: "Bash",
       input: { command: cmd.args },
       threadId,
       channelId: post.channel_id,
     });

     if (!approved.approved) {
       await client.postMessage(
         post.channel_id,
         "_Permission denied - system admin did not approve_",
         threadId
       );
       return;
     }

     // Execute the bash command (with proper sanitization!)
     // ... implementation here ...
   }
   ```

4. **Test in Mattermost:**
   ```
   You: !bash ls -la

   Bot: 🔒 **Permission Request**

        Tool: `Bash`

        ```bash
        ls -la
        ```

        React with:
        👍 to approve (this time only)
        ✅ to approve and **always allow** `Bash`
        👎 to deny

   [Bot adds 👍 ✅ 👎 reactions to the post]

   You (as system admin): [Click 👍 reaction]

   Bot: [Executes command and shows output]
   ```

## What Happens:

1. **Permission request posted** with the command details
2. **Reaction options added** by the bot
3. **System admin reacts** with approval/denial
4. **Bot validates** reactor is system admin via Mattermost API
5. **Command executes** (approved) or cancels (denied)

## Security Flow:

```
User sends: !bash rm -rf /

┌─────────────────────────────────┐
│  Permission System              │
├─────────────────────────────────┤
│  1. Post request                │
│  2. Add reaction options        │
│  3. Wait for reaction           │
│  4. Validate system admin       │
│  5. Return approved/denied      │
└─────────────────────────────────┘
           │
           ├─ Approved → Execute command
           └─ Denied   → Send "permission denied" message
```

## Testing Non-Admin Users

1. Regular user (non-admin) clicks 👍
   - Bot logs: `[permission] abc12345 is not system admin, ignoring reaction`
   - Nothing happens, still waiting

2. System admin clicks 👍
   - Bot logs: `[permission] approved by system admin def67890`
   - Command executes

## Testing Always-Allow

1. System admin clicks ✅ on first request
   - Bot logs: `[permission] approved by system admin (always allow)`
   - Command executes
   - Tool added to always-allowed list

2. Send same command again
   - Bot logs: `[permission] Bash auto-approved (always allowed)`
   - No permission request, executes immediately

## Integration Points

The permission system can be used for:

- **Bash commands** - Before executing shell commands
- **File operations** - Before writing/editing files
- **Aider operations** - Before letting aider modify code
- **API calls** - Before hitting external APIs
- **Database operations** - Before modifying data

## Example Integration:

```typescript
// Before dangerous operation
if (config.requirePermissions) {
  const result = await requestPermission(client, {
    toolName: "FileWrite",
    input: {
      file_path: "/etc/hosts",
      content: "127.0.0.1 evil.com"
    },
    threadId,
    channelId,
  });

  if (!result.approved) {
    return "❌ Permission denied";
  }

  if (result.alwaysAllow) {
    log.info("FileWrite now always allowed for future requests");
  }
}

// Execute the operation
fs.writeFileSync(file_path, content);
```
