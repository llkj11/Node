import type { AgentRuntime } from "./runtime.js";
import type { ToolCall, ToolResult, ToolDefinition } from "../tools/types.js";
import type { ToolRunner } from "../tools/runner.js";
import type { ModelProvider, ModelMessage, StreamEvent, TokenUsage } from "../models/types.js";
import { runToolLoop } from "./tool-loop.js";
import { recordUsage } from "../models/session-usage.js";

export type AgentMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
};

export type AgentRunResult = {
  response: string;
  toolCalls: ToolCall[];
  toolResults: ToolResult[];
  messages: AgentMessage[];
  /** Aggregated token usage for this run */
  usage?: TokenUsage;
  /** Model used for the run */
  model?: string;
};

export type AgentRunParams = {
  runtime: AgentRuntime;
  provider: ModelProvider;
  toolRunner: ToolRunner;
  tools: ToolDefinition[];
  messages: AgentMessage[];
  sessionKey?: string;
  workspaceDir?: string;
  onStream?: (event: StreamEvent) => void;
  maxToolLoops?: number;
};

export async function runAgent(params: AgentRunParams): Promise<AgentRunResult> {
  const transcript: AgentMessage[] = [...params.messages];
  const allToolCalls: ToolCall[] = [];
  const allToolResults: ToolResult[] = [];
  const maxLoops = params.maxToolLoops ?? 4;
  let responseText = "";
  let totalUsage: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let usedModel: string | undefined;

  for (let attempt = 0; attempt < maxLoops; attempt += 1) {
    const modelResponse = await params.provider.run({
      messages: transcript as ModelMessage[],
      tools: params.tools,
      sessionKey: params.sessionKey,
      agentId: params.runtime.config.agentId,
      workspaceDir: params.workspaceDir,
      onStream: params.onStream
    });

    responseText = modelResponse.text ?? "";
    usedModel = modelResponse.model ?? usedModel;

    // Accumulate usage
    if (modelResponse.usage) {
      totalUsage.input = (totalUsage.input ?? 0) + (modelResponse.usage.input ?? 0);
      totalUsage.output = (totalUsage.output ?? 0) + (modelResponse.usage.output ?? 0);
      totalUsage.cacheRead = (totalUsage.cacheRead ?? 0) + (modelResponse.usage.cacheRead ?? 0);
      totalUsage.cacheWrite = (totalUsage.cacheWrite ?? 0) + (modelResponse.usage.cacheWrite ?? 0);

      // Record to session usage tracker
      if (params.sessionKey) {
        recordUsage(params.sessionKey, usedModel, modelResponse.usage);
      }
    }

    if (responseText) {
      transcript.push({ role: "assistant", content: responseText });
      params.onStream?.({ type: "assistant_delta", delta: responseText });
      params.onStream?.({ type: "assistant_message", text: responseText });
    }

    const toolCalls = modelResponse.toolCalls ?? [];
    if (toolCalls.length === 0) break;
    for (const call of toolCalls) {
      params.onStream?.({ type: "tool_call", toolCall: call });
    }

    const toolOutcome = await runToolLoop(toolCalls, params.toolRunner);
    allToolCalls.push(...toolOutcome.toolCalls);
    allToolResults.push(...toolOutcome.toolResults);

    for (const result of toolOutcome.toolResults) {
      const payload = {
        id: result.id,
        name: result.name,
        output: result.output,
        isError: result.isError ?? false
      };
      transcript.push({ role: "tool", content: JSON.stringify(payload) });
      params.onStream?.({ type: "tool_result", toolResult: result });
    }

    if (requiresApproval(toolOutcome.toolResults)) break;
  }

  // Only include usage if we have data
  const hasUsage = (totalUsage.input ?? 0) > 0 || (totalUsage.output ?? 0) > 0;

  return {
    response: responseText,
    toolCalls: allToolCalls,
    toolResults: allToolResults,
    messages: transcript,
    usage: hasUsage ? totalUsage : undefined,
    model: usedModel
  };
}

function requiresApproval(results: ToolResult[]): boolean {
  return results.some((result) => {
    if (!result.isError) return false;
    if (!result.output || typeof result.output !== "object") return false;
    return (result.output as { error?: string }).error === "approval_required";
  });
}
