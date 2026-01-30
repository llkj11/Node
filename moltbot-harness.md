# Moltbot Core Harness / Execution Loop

## Overview

The core execution harness handles agent runs, tool execution, and message processing. Located in `/src/agents/pi-embedded-runner/`.

## Main Entry Point

`runEmbeddedPiAgent()` in `/src/agents/pi-embedded-runner/run.ts`

## Execution Workflow

```
┌─────────────────────────────────────────────────────────┐
│                    1. Parse Input                        │
│   (session, workspace, model, message, tools, auth)     │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                  2. Model Resolution                     │
│        (load models.json, validate, check context)      │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                 3. Auth Profile Setup                    │
│     (build profile order, check cooldowns, lock)        │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│              4. System Prompt Construction               │
│      (base prompt, skills, tools, context/workspace)    │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                  5. Tool Creation                        │
│   (exec, read/write, sandbox, plugin, channel tools)    │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                 6. Message Building                      │
│  (load history, sanitize, apply limits, fix ordering)   │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                  7. API Invocation                       │
│       (call model, stream response, handle tools)       │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                 8. Tool Execution Loop                   │
│     (parse calls, execute handlers, append results)     │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                9. Fallback on Failure                    │
│   (classify error, rotate profile, try fallback model)  │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│               10. Compaction (if needed)                 │
│      (token count, trigger compaction, summarize)       │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                   11. Final Result                       │
│      (return usage, update session, trigger hooks)      │
└─────────────────────────────────────────────────────────┘
```

## Input Parameters

```typescript
type RunEmbeddedPiAgentParams = {
  sessionId: string;
  sessionKey: string;
  workspace: string;
  model: ModelConfig;
  provider: string;
  message: UserMessage;
  thinkingLevel?: ThinkingLevel;
  tools: ToolDefinition[];
  authProfile?: string;
  sandbox?: SandboxConfig;
};
```

## Step Details

### 1. Parse Input
Extract and validate all input parameters for the agent run.

### 2. Model Resolution
```typescript
resolveModel() {
  // Load models.json
  // Validate model exists in catalog
  // Ensure context window is sufficient
}
```

### 3. Auth Profile Setup
```typescript
// Build profile order (last-used first)
// Lock to specific profile if user-specified
// Check cooldowns from previous failures
```

### 4. Context Window Guard
```typescript
const CONTEXT_WINDOW_HARD_MIN_TOKENS = 256;
const CONTEXT_WINDOW_WARN_BELOW_TOKENS = 2000;

evaluateContextWindowGuard() {
  // Block model if insufficient context
  // Warn if approaching limits
}
```

### 5. System Prompt Construction
```typescript
buildSystemPrompt() {
  // Base prompt (Clawdbot identity)
  // Skills section (markdown formatted)
  // Tool definitions (JSON schema)
  // Context/workspace info
}
```

### 6. Tool Creation
```typescript
createClawdbotCodingTools() {
  // Exec/Process (shell commands)
  // Read/Write/Edit (file operations)
  // Sandbox tools (restricted workspace)
  // Plugin tools (from extensions)
  // Channel tools (messaging)
  // Clawdbot tools (gateway, sessions, agents)
  // Apply tool policy enforcement
}
```

### 7. Message Building
```typescript
buildEmbeddedRunPayloads() {
  // Load session history
  // Sanitize old messages (tool calls, images)
  // Apply history limit (provider-specific)
  // Fix turn ordering (Google quirks)
  // Append new user message
}
```

### 8. API Invocation
```typescript
runEmbeddedAttempt() {
  // Call model API with payload
  // Stream response or wait for completion
  // Handle tool calls
}
```

### 9. Tool Execution Loop
```
Model returns tool calls
  ↓
Parse tool call requests
  ↓
Execute tool handlers
  ↓
Append results to transcript
  ↓
Send updated transcript to model
  ↓
Loop until no more tool calls
```

### 10. Fallback on Failure
```typescript
// Classify error (auth, rate-limit, context, timeout)
// Rotate to next auth profile if applicable
// Downgrade thinking level if reasoning failed
// Retry with fallback model if configured
// Track profile failures with cooldown
```

### 11. Compaction
```typescript
// Token counting on session + response
// Trigger compaction if nearing limit
// Merge/summarize old messages
```

### 12. Final Result
```typescript
type AgentRunResult = {
  usage: TokenUsage;
  error?: Error;
  transcript: Message[];
};
// Update session store
// Trigger hooks
```

## Message Handling

`/src/gateway/server-chat.ts`:

```typescript
createAgentEventHandler() {
  // WebSocket chat events
  // Stream messages as they arrive
  // Build replies with tool execution updates
  // Deliver to requested channels
}
```

## Session Persistence

Located in `/src/sessions/`:

- **Format**: JSONL (one message per line)
- **Location**: `~/.clawdbot/agents/{agentId}/sessions/{sessionKey}.jsonl`
- **Auto-loading**: On first use
- **Atomic writes**: With lock file

### Message Format
```json
{
  "role": "user|assistant",
  "content": [ ... ],
  "tool_call_id": "...",
  "tool_calls": [ ... ]
}
```

## Concurrency Control

`/src/process/command-queue.ts`:

- Lane-based execution (global + session-specific)
- Per-lane task queue
- Prevents concurrent modification

```typescript
class CommandQueue {
  globalLane: TaskQueue;
  sessionLanes: Map<string, TaskQueue>;

  enqueue(lane: string, task: Task): Promise<Result>;
}
```

## Tool Execution

### Tool Types
1. **Exec/Process**: Shell commands with approval
2. **Read/Write/Edit**: File operations
3. **Sandbox**: Restricted workspace tools
4. **Plugin**: Extension-provided tools
5. **Channel**: Messaging tools
6. **Clawdbot**: Gateway/session/agent tools

### Policy Enforcement
```typescript
// /src/agents/pi-tools.policy.ts
enforceToolPolicy(tool: Tool, context: Context): boolean {
  // Check global allowlist/denylist
  // Check provider-specific policies
  // Check agent-specific policies
  // Check profile-level policies
  // Check subagent restrictions
}
```

## Session Transcript Repair

`/src/agents/session-transcript-repair.ts`:

- Validates message sequence
- Removes orphaned tool calls
- Sanitizes tool results

## Hooks Integration

Execution triggers hooks at key points:

- `session:before-run` - Before agent executes
- `session:after-run` - After completion
- `transcript:update` - When session updated
