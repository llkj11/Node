import type { ToolDefinition, ToolCall, ToolResult } from "../tools/types.js";

export type ModelMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
};

export type StreamEvent =
  | { type: "assistant_delta"; delta: string }
  | { type: "assistant_message"; text: string }
  | { type: "tool_call"; toolCall: ToolCall }
  | { type: "tool_result"; toolResult: ToolResult }
  | { type: "error"; message: string };

/**
 * Token usage reported by providers.
 * Normalized from various provider formats (input_tokens, prompt_tokens, etc.)
 */
export type TokenUsage = {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  total?: number;
};

export type ModelRunParams = {
  messages: ModelMessage[];
  tools: ToolDefinition[];
  sessionKey?: string;
  agentId?: string;
  workspaceDir?: string;
  onStream?: (event: StreamEvent) => void;
};

export type ModelRunResult = {
  text: string;
  toolCalls?: ToolCall[];
  /** Token usage from this request */
  usage?: TokenUsage;
  /** Model identifier used for the request */
  model?: string;
};

export type ModelProvider = {
  name: string;
  run: (params: ModelRunParams) => Promise<ModelRunResult>;
};

/**
 * Normalize usage from various provider response formats
 */
export function normalizeUsage(raw?: Record<string, unknown> | null): TokenUsage | undefined {
  if (!raw) return undefined;

  const asNum = (v: unknown): number | undefined => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    return undefined;
  };

  const input = asNum(
    raw.input ?? raw.inputTokens ?? raw.input_tokens ?? raw.promptTokens ?? raw.prompt_tokens
  );
  const output = asNum(
    raw.output ?? raw.outputTokens ?? raw.output_tokens ?? raw.completionTokens ?? raw.completion_tokens
  );
  const cacheRead = asNum(raw.cacheRead ?? raw.cache_read ?? raw.cache_read_input_tokens);
  const cacheWrite = asNum(raw.cacheWrite ?? raw.cache_write ?? raw.cache_creation_input_tokens);
  const total = asNum(raw.total ?? raw.totalTokens ?? raw.total_tokens);

  if (input === undefined && output === undefined && total === undefined) {
    return undefined;
  }

  return { input, output, cacheRead, cacheWrite, total };
}

/**
 * Format usage for display (e.g., "1.2k in / 450 out")
 */
export function formatUsage(usage?: TokenUsage): string | null {
  if (!usage) return null;
  const parts: string[] = [];

  if (usage.input !== undefined) {
    parts.push(`${formatTokenCount(usage.input)} in`);
  }
  if (usage.output !== undefined) {
    parts.push(`${formatTokenCount(usage.output)} out`);
  }
  if (usage.cacheRead && usage.cacheRead > 0) {
    parts.push(`${formatTokenCount(usage.cacheRead)} cached`);
  }

  return parts.length > 0 ? parts.join(" / ") : null;
}

function formatTokenCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}
