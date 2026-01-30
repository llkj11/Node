# Comparison: Moltbot vs Your Node Agent

## Architecture Overview

| Aspect | Moltbot | Your Node Agent |
|--------|---------|-----------------|
| **Core Pattern** | Full agent harness with SDK | Shell wrapper around Claude CLI |
| **API Integration** | Direct API calls via SDKs | Delegates to `claude` CLI binary |
| **Tool Handling** | Custom tool execution engine | Claude CLI handles tools internally |
| **Streaming** | Real-time delta streaming | Waits for full response (execSync) |
| **Session Management** | Custom JSONL storage + routing | Claude CLI's built-in sessions |
| **Memory** | Vector DB + embeddings | Markdown files (memory.md + daily logs) |
| **Multi-Model** | Provider abstraction layer | Single model (whatever Claude CLI uses) |

## How Your Agent Works

```
WhatsApp Message
  ↓
index.js receives via Baileys
  ↓
execSync("claude --print --output-format json ...")
  ↓
Claude CLI does EVERYTHING:
  - API calls
  - Tool execution
  - Context management
  - Session persistence
  ↓
Parse JSON response
  ↓
Send back via WhatsApp
```

**Your agent is essentially a transport layer.** The Claude CLI is doing all the real work.

### Key Code (index.js:220-299)

```javascript
function runClaude(message, sessionId = null) {
  const effectiveSessionId = sessionId || randomUUID();
  const baseArgs = `--print --output-format json --dangerously-skip-permissions --add-dir /`;

  let cmd;
  if (sessionId) {
    cmd = `claude ${baseArgs} --resume '${sessionId}' '${escapedMessage}'`;
  } else {
    cmd = `claude ${baseArgs} --session-id '${effectiveSessionId}' '${escapedMessage}'`;
  }

  const output = execSync(cmd, {
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 10 * 1024 * 1024,
    cwd: HOME_DIR,
  });

  const result = JSON.parse(output);
  return { response: result.result, sessionId: effectiveSessionId };
}
```

## How Moltbot Works

```
Channel Message (Discord/Telegram/WhatsApp/etc)
  ↓
Channel Plugin normalizes message
  ↓
Routing resolves agent + session key
  ↓
Gateway dispatches to runEmbeddedPiAgent()
  ↓
  ├── Build system prompt with tools
  ├── Load session history from JSONL
  ├── Select model + auth profile
  ↓
API Call (direct to OpenAI/Anthropic/Google/Bedrock)
  ↓
  ├── Stream response deltas → emit to channel
  ├── Parse tool calls from response
  ├── Execute tools with policy checks
  ├── Collect results, sanitize
  ├── Send tool results back to model
  ├── Loop until no more tool calls
  ↓
Finalize transcript, trigger hooks
  ↓
Channel Plugin formats + sends response
```

## Detailed Differences

### 1. Tool Execution

**Moltbot:**
```typescript
// Tools defined with JSON schema
const myTool: AgentTool = {
  name: "read_file",
  description: "Read a file",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string" }
    },
    required: ["path"]
  },
  execute: async (toolCallId, params, signal, onUpdate) => {
    // Custom execution logic
    const content = await fs.readFile(params.path);
    return jsonResult({ content });
  }
};

// Tool calls parsed from model response
// Executed with policy checks
// Results sanitized and sent back
```

**Your Agent:**
```javascript
// No tool definitions - Claude CLI has its own
// Tool execution happens inside the CLI process
// You only see the final text output
```

### 2. Streaming

**Moltbot:**
```typescript
// Real-time streaming with deltas
handleMessageUpdate(ctx, evt) {
  const delta = evt.assistantMessageEvent?.delta;
  ctx.state.deltaBuffer += delta;

  // Emit immediately to channel
  emitAgentEvent({
    stream: "assistant",
    data: { text: ctx.state.deltaBuffer, delta }
  });
}
```

**Your Agent:**
```javascript
// Blocking call - waits for complete response
const output = execSync(cmd, { timeout: 120000 });
// User sees nothing until Claude finishes (could be 2 minutes)
```

### 3. Multi-Model Support

**Moltbot:**
```typescript
// Abstract provider layer
const providers = {
  anthropic: { baseUrl, apiKey, models: [...] },
  openai: { baseUrl, apiKey, models: [...] },
  google: { baseUrl, apiKey, models: [...] },
  bedrock: { /* AWS SDK */ }
};

// Fallback on failure
if (error.type === "rate_limit") {
  rotateToNextProfile();
  tryFallbackModel();
}
```

**Your Agent:**
```javascript
// Single model via CLI
// Whatever model Claude Code is configured to use
// No fallback, no switching
```

### 4. Memory System

**Moltbot:**
```typescript
// Vector database with embeddings
class MemoryIndexManager {
  // SQLite + sqlite-vec
  // Chunk documents
  // Generate embeddings (OpenAI/Gemini/local)
  // Hybrid search (BM25 + vector)
}

// Auto-indexes session transcripts
// Semantic search across all history
```

**Your Agent:**
```javascript
// Markdown files
// memory.md - persistent facts
// memory/YYYY-MM-DD.md - daily logs
// Claude reads these as context (manual)
```

### 5. Session Management

**Moltbot:**
```typescript
// Custom session key format
// agent:{agentId}:{channel}:dm:{peerId}

// JSONL storage with message-level granularity
// Transcript repair for orphaned tool calls
// Compaction when context grows large
// Per-peer, per-channel, or shared sessions
```

**Your Agent:**
```javascript
// Delegates to Claude CLI
// sessions.json maps WhatsApp chat ID → Claude session ID
// --resume '${sessionId}' or --session-id '${newId}'
```

### 6. Error Handling

**Moltbot:**
```typescript
// Classify error type
const reason = classifyFailoverReason(error);
// auth, rate_limit, context_overflow, timeout, unknown

// Rotate auth profiles with cooldown
// Downgrade thinking level
// Try fallback model
// Track failures per profile
```

**Your Agent:**
```javascript
try {
  const output = execSync(cmd, { timeout: 120000 });
} catch (err) {
  // Just forward error message to WhatsApp
  await sock.sendMessage(chatId, { text: `Error: ${err.message}` });
}
```

## What You're Missing (That Moltbot Has)

1. **Real-time streaming** - Users wait up to 2 min with no feedback
2. **Multi-model fallback** - If rate limited, you're stuck
3. **Tool policy system** - Can't restrict what tools are available
4. **Semantic memory search** - Can't search past conversations by meaning
5. **Parallel tool execution visibility** - Can't see/control tool runs
6. **Hot reload** - Must restart to change config
7. **Multiple channels** - WhatsApp only
8. **Subagent spawning** - Can't delegate to specialized agents
9. **Cron scheduling** - No scheduled tasks
10. **Gateway API** - No external control interface

## What You Have That's Good

1. **Simplicity** - ~450 lines of JS vs Moltbot's thousands
2. **Claude Code harness** - All the tool execution, coding ability, etc. comes free
3. **Session isolation** - Each WhatsApp chat gets its own session
4. **Media support** - Can send images/audio/files via tags
5. **Stats tracking** - Token usage, costs, weekly aggregates
6. **Memory files** - Simple but effective persistent memory

## Recommendations for Your Multi-Model Agent

If you want to mimic Moltbot's harness while keeping simplicity:

### Phase 1: Direct API Integration
Replace `execSync("claude ...")` with direct API calls:
```javascript
const Anthropic = require('@anthropic-ai/sdk');
const OpenAI = require('openai');

// Now you control the execution loop
// Can add streaming, tool handling, multi-model
```

### Phase 2: Tool System
Define your own tools with execution handlers:
```javascript
const tools = [
  {
    name: "read_file",
    description: "Read file contents",
    input_schema: { type: "object", properties: { path: { type: "string" } } },
    execute: async (params) => fs.readFileSync(params.path, 'utf8')
  }
];
```

### Phase 3: Multi-Model with Fallback
```javascript
const providers = [
  { name: 'anthropic', client: new Anthropic(), models: ['claude-sonnet-4-20250514'] },
  { name: 'openai', client: new OpenAI(), models: ['gpt-4o'] }
];

async function runWithFallback(messages, tools) {
  for (const provider of providers) {
    try {
      return await callProvider(provider, messages, tools);
    } catch (err) {
      if (isRateLimitError(err)) continue;
      throw err;
    }
  }
}
```

### Phase 4: Streaming
```javascript
// Stream responses to WhatsApp in chunks
for await (const chunk of stream) {
  buffer += chunk.delta;
  if (buffer.length > 500 || chunk.stop) {
    await sock.sendMessage(chatId, { text: buffer });
    buffer = '';
  }
}
```

### Phase 5: Memory Upgrade
Add vector search for semantic memory:
```javascript
const { LanceDB } = require('lancedb');
// Or use sqlite-vec like Moltbot
// Embed conversations, search by meaning
```

## The Trade-off

**Moltbot's approach**: Full control, maximum flexibility, complex codebase
**Your current approach**: Simple, leverages Claude Code, limited control

The question is: how much control do you need? If Claude Code's harness is working well, you might just need to add streaming and multi-model fallback rather than rebuilding everything.
