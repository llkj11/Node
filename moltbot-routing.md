# Moltbot Routing & Session Management

## Overview

Session key generation, routing resolution, and transcript management. Located in `/src/routing/` and `/src/sessions/`.

## Session Key Format

Defined in `/src/routing/session-key.ts`:

### Key Patterns

```
agent:{agentId}:{mainKey}                          # Main session
agent:{agentId}:{channel}:dm:{peerId}              # Per-peer DM
agent:{agentId}:dm:{peerId}                        # Cross-channel DM
agent:{agentId}:{channel}:group:{groupId}          # Group chat
agent:{agentId}:{channel}:channel:{channelId}      # Channel
subagent:{parentKey}:{childId}                     # Subagent session
```

### Examples

```
agent:main:default                          # Main agent, default session
agent:main:discord:dm:123456789             # Discord DM with user
agent:main:telegram:group:987654321         # Telegram group
agent:main:slack:channel:C0123456789        # Slack channel
subagent:agent:main:default:task-1          # Subagent of main
```

## Routing Resolution

Located in `/src/routing/resolve-route.ts`:

### Input Parameters

```typescript
type RouteInput = {
  channel: string;           // discord, telegram, slack, etc.
  peer: PeerInfo;            // DM, group, or channel info
  accountId?: string;        // Multi-account support
};

type PeerInfo = {
  type: "dm" | "group" | "channel";
  id: string;
  guildId?: string;          // Discord server
  teamId?: string;           // Slack workspace
};
```

### Resolution Priority

1. **Peer-specific**: Exact DM/group ID match
2. **Guild/Team**: Discord server / Slack workspace
3. **Account**: Multiple accounts per channel
4. **Channel**: Fallback by channel type
5. **Default**: Agent's primary session

### Binding Configuration

```json5
{
  "agents": {
    "list": [
      {
        "id": "main",
        "bindings": [
          {
            "match": {
              "channel": "discord",
              "guildId": "1234567890"
            },
            "agentId": "main",
            "sessionKey": "discord-server"
          },
          {
            "match": {
              "channel": "telegram",
              "peerId": "987654321"
            },
            "agentId": "main",
            "sessionKey": "telegram-vip"
          },
          {
            "match": { "channel": "telegram" },
            "agentId": "main"
            // Uses default session key
          }
        ]
      }
    ]
  }
}
```

## DM Scope Options

```typescript
type DmScope = "main" | "per-peer" | "per-channel-peer";
```

- **main**: All DMs share main session
- **per-peer**: One session per peer ID (cross-channel)
- **per-channel-peer**: One per (channel, peer) combination

### Configuration

```json5
{
  "agents": {
    "defaults": {
      "dmScope": "per-peer"
    }
  }
}
```

## Session Storage

Located in `/src/sessions/`:

### Storage Format

- **Format**: JSONL (newline-delimited JSON)
- **Location**: `~/.clawdbot/agents/{agentId}/sessions/{sessionKey}.jsonl`
- **One message per line**

### Message Structure

```json
{"role":"user","content":[{"type":"text","text":"Hello"}]}
{"role":"assistant","content":[{"type":"text","text":"Hi there!"}]}
{"role":"user","content":[{"type":"text","text":"Run ls"}]}
{"role":"assistant","content":[{"type":"tool_use","id":"1","name":"exec","input":{"command":"ls"}}]}
{"role":"user","content":[{"type":"tool_result","tool_use_id":"1","content":"file1.txt\nfile2.txt"}]}
```

### Session Operations

```typescript
// Load session
loadSession(agentId: string, sessionKey: string): Message[]

// Save session
saveSession(agentId: string, sessionKey: string, messages: Message[]): void

// Append message
appendMessage(agentId: string, sessionKey: string, message: Message): void

// Delete session
deleteSession(agentId: string, sessionKey: string): void

// List sessions
listSessions(agentId: string): string[]
```

## Session Locking

`/src/agents/session-write-lock.ts`:

```typescript
class SessionWriteLock {
  acquire(sessionKey: string): Promise<Lock>;
  release(lock: Lock): void;
}

// Prevents concurrent writes to same session
// Uses file-based locks
```

## Session Transcript Repair

`/src/agents/session-transcript-repair.ts`:

### Repair Operations

- Validate message sequence
- Remove orphaned tool calls
- Sanitize tool results
- Fix turn ordering

```typescript
repairTranscript(messages: Message[]): Message[] {
  // 1. Validate message roles alternate correctly
  // 2. Remove tool_use without matching tool_result
  // 3. Remove tool_result without matching tool_use
  // 4. Sanitize sensitive data in results
  return repairedMessages;
}
```

## Session Compaction

When sessions grow too large:

```typescript
compactSession(messages: Message[], maxTokens: number): Message[] {
  // 1. Count tokens
  // 2. If over limit, summarize old messages
  // 3. Keep recent messages intact
  // 4. Return compacted transcript
}
```

## Multi-Agent Routing

### Subagent Sessions

```
Parent session: agent:main:default
  ↓
Spawn subagent
  ↓
Subagent session: subagent:agent:main:default:task-1
```

### Session Inheritance

- Subagents can read parent session
- Writes isolated to subagent session
- Parent can access subagent results

## Gateway Session API

### List Sessions

```typescript
// Gateway method
"session.list" → string[]
```

### Load Session

```typescript
// Gateway method
"session.load" → {
  sessionKey: string;
  messages: Message[];
}
```

### Save Session

```typescript
// Gateway method
"session.save" → {
  sessionKey: string;
  messages: Message[];
}
```

### Delete Session

```typescript
// Gateway method
"session.delete" → { success: boolean }
```

## Session Indexing

Sessions are automatically indexed for memory search:

```
Session file updated
  ↓
Detect changes (file hash)
  ↓
Parse JSONL messages
  ↓
Chunk content
  ↓
Generate embeddings
  ↓
Store in vector index
```

See `moltbot-memory.md` for details.

## File Structure

```
~/.clawdbot/
└── agents/
    └── {agentId}/
        └── sessions/
            ├── default.jsonl
            ├── discord-dm-123456789.jsonl
            ├── telegram-group-987654321.jsonl
            └── ...
```
