import type { ToolRegistry } from "./registry.js";
import type { ToolRunner } from "./runner.js";
import type { ToolCall } from "./types.js";

export type PiAgentTool = {
  name: string;
  description?: string;
  parameters: unknown;
  execute: (
    toolCallId: string,
    params: unknown,
    signal?: AbortSignal,
    onUpdate?: (partial: unknown) => void
  ) => Promise<unknown>;
};

export function toPiAgentTools(registry: ToolRegistry, runner: ToolRunner): PiAgentTool[] {
  return registry.list().map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    parameters: tool.parameters,
    execute: async (toolCallId, params) => {
      const call: ToolCall = {
        id: toolCallId,
        name: tool.name,
        input: (params as Record<string, unknown>) ?? {}
      };
      const result = await runner.execute(call);
      return jsonResult(result);
    }
  }));
}

function jsonResult(payload: unknown): { content: Array<{ type: string; text: string }>; details: unknown } {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2)
      }
    ],
    details: payload
  };
}
