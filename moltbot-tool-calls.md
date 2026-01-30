# Moltbot Tool Call Mechanics - Deep Dive

## Tool Definition Schema

Tools follow the `AgentTool` interface from `@mariozechner/pi-agent-core`:

```typescript
interface AgentTool {
  name: string;
  label?: string;
  description?: string;
  parameters: any;  // JSON schema (TypeBox or plain objects)
  execute: (
    toolCallId: string,
    params: unknown,
    signal?: AbortSignal,
    onUpdate?: AgentToolUpdateCallback<unknown>
  ) => Promise<AgentToolResult<unknown>>;
}
```

### Conversion to Provider Format

Tools are converted via `toToolDefinitions()` in `/src/agents/pi-tool-definition-adapter.ts`:

```typescript
export function toToolDefinitions(tools: AnyAgentTool[]): ToolDefinition[] {
  return tools.map((tool) => ({
    name: tool.name,
    label: tool.label ?? name,
    description: tool.description ?? "",
    parameters: tool.parameters,
    execute: async (toolCallId, params, onUpdate, _ctx, signal) => {
      try {
        return await tool.execute(toolCallId, params, signal, onUpdate);
      } catch (err) {
        // Converts errors to jsonResult with status: "error"
        return jsonResult({ status: "error", tool: name, error: message });
      }
    }
  }));
}
```

## Tool Call Parsing

Located in `/src/agents/session-tool-result-guard.ts`:

```typescript
function extractAssistantToolCalls(msg: AssistantMessage): ToolCall[] {
  const toolCalls: ToolCall[] = [];
  for (const block of msg.content) {
    // Supports multiple formats:
    // - "toolCall" (Anthropic)
    // - "toolUse" (legacy Anthropic)
    // - "functionCall" (OpenAI-style)
    if (rec.type === "toolCall" || rec.type === "toolUse" || rec.type === "functionCall") {
      toolCalls.push({ id: rec.id, name: rec.name });
    }
  }
  return toolCalls;
}
```

## Tool Execution Flow

### 1. Tool Start
```typescript
handleToolExecutionStart(ctx, evt) {
  // Flush pending text before tool runs
  ctx.flushBlockReplyBuffer();

  // Track metadata
  const meta = extendExecMeta(toolName, args, inferToolMetaFromArgs(toolName, args));
  ctx.state.toolMetaById.set(toolCallId, meta);

  // Emit start event
  emitAgentEvent({
    stream: "tool",
    data: { phase: "start", name: toolName, toolCallId, args }
  });
}
```

### 2. Tool Update (Streaming Results)
```typescript
handleToolExecutionUpdate(ctx, evt) {
  const sanitized = sanitizeToolResult(evt.partialResult);
  emitAgentEvent({
    stream: "tool",
    data: { phase: "update", name, toolCallId, partialResult: sanitized }
  });
}
```

### 3. Tool End
```typescript
handleToolExecutionEnd(ctx, evt) {
  const isError = isToolResultError(result);
  const sanitizedResult = sanitizeToolResult(result);

  // Track errors
  if (isError) {
    ctx.state.lastToolError = { toolName, meta, error: extractToolErrorMessage(sanitizedResult) };
  }

  // Emit result
  emitAgentEvent({
    stream: "tool",
    data: { phase: "result", name, toolCallId, meta, isError, result: sanitizedResult }
  });
}
```

## Tool Result Sanitization

```typescript
const TOOL_RESULT_MAX_CHARS = 8000;
const TOOL_ERROR_MAX_CHARS = 400;

function sanitizeToolResult(result: unknown): unknown {
  // Truncate text to 8000 chars
  if (type === "text") {
    return { ...entry, text: truncateToolText(entry.text) };
  }
  // Remove image data, track bytes
  if (type === "image") {
    return { ...cleaned, bytes, omitted: true };
  }
}
```

## Parallel Tool Execution

Multiple tool calls extracted from single assistant message:
```typescript
// pi-agent-core handles parallel execution internally
const toolCalls = extractToolCalls(assistantMessage);
// All tools executed, results collected, then sent back to model
```

## Streaming Architecture

Three concurrent event streams:

### 1. Assistant Stream
```typescript
emitAgentEvent({
  stream: "assistant",
  data: { text: cleanedText, delta: deltaText, mediaUrls }
});
```

### 2. Tool Stream
```typescript
emitAgentEvent({
  stream: "tool",
  data: { phase: "start|update|result", name, toolCallId, args, result }
});
```

### 3. Block Reply Stream (Callback)
```typescript
onBlockReply?.({ text, mediaUrls, audioAsVoice, replyToId });
```

## Message Format

Messages use pi-agent-core structure:

```typescript
type AgentMessage = {
  role: "user" | "assistant" | "toolResult" | "system";
  content?: string | Array<{
    type: "text" | "toolCall" | "toolUse" | "image" | ...;
    text?: string;
    id?: string;
    name?: string;
    input?: Record<string, unknown>;
    result?: unknown;
  }>;
};
```

## HTTP Tool Invocation

Direct tool invocation via gateway:

```typescript
// POST /tools/invoke
// Body: { tool: string, action?: string, args?: Record, sessionKey?: string }

handleToolsInvokeHttpRequest(req, res, opts) {
  // 1. Authenticate
  // 2. Build tools with policy filtering
  // 3. Find tool by name
  // 4. Execute with merged args
  // 5. Return result
}
```

## Error Handling

```typescript
// Standard error format
return jsonResult({
  status: "error",
  tool: toolName,
  error: errorMessage,
});

// Error detection
function isToolResultError(result: unknown): boolean {
  const status = result?.details?.status;
  return status === "error" || status === "timeout";
}
```

## Context Management

System prompt built with:
- Workspace context
- Tool definitions & summaries
- Provider/model specific instructions
- Channel-specific guidance
- Timezone & time context

Session history managed by `SessionManager`:
- Load conversation history
- Apply token limits
- Append new messages
- Handle compaction when context grows
