import type { ToolDefinition, ToolResult, ToolCall } from "./types.js";

export type ToolHandler = (call: ToolCall) => Promise<ToolResult>;

export class ToolRegistry {
  private readonly tools = new Map<string, { def: ToolDefinition; handler: ToolHandler }>();

  register(def: ToolDefinition, handler: ToolHandler): void {
    this.tools.set(def.name, { def, handler });
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((entry) => entry.def);
  }

  async execute(call: ToolCall): Promise<ToolResult> {
    const entry = this.tools.get(call.name);
    if (!entry) {
      return { id: call.id, name: call.name, output: { error: "tool_not_found" }, isError: true };
    }
    return entry.handler(call);
  }
}
