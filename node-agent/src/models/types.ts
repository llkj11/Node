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
};

export type ModelProvider = {
  name: string;
  run: (params: ModelRunParams) => Promise<ModelRunResult>;
};
