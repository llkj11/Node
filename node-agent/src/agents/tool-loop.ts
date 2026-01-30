import type { ToolCall, ToolResult } from "../tools/types.js";
import type { ToolRunner } from "../tools/runner.js";

export type ToolLoopOutcome = {
  toolCalls: ToolCall[];
  toolResults: ToolResult[];
};

export async function runToolLoop(toolCalls: ToolCall[], runner: ToolRunner): Promise<ToolLoopOutcome> {
  const toolResults: ToolResult[] = [];
  for (const call of toolCalls) {
    const result = await runner.execute(call);
    toolResults.push(result);
  }
  return { toolCalls, toolResults };
}
