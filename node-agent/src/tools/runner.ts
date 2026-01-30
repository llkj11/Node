import type { ToolCall, ToolResult } from "./types.js";
import type { ToolRegistry } from "./registry.js";
import type { ToolPolicy } from "./policy.js";
import type { ApprovalStore } from "../approvals/store.js";
import type { AuditLogger } from "../security/audit-log.js";
import type { SandboxPolicy } from "../security/sandbox.js";
import { checkSandbox } from "../security/sandbox-guard.js";

export type ToolRunner = {
  execute: (call: ToolCall, options?: ToolRunnerOptions) => Promise<ToolResult>;
};

export type ToolRunnerOptions = {
  forceAllow?: boolean;
};

export function createToolRunner(
  registry: ToolRegistry,
  policy: ToolPolicy,
  approvals?: ApprovalStore,
  audit?: AuditLogger,
  sandbox?: SandboxPolicy
): ToolRunner {
  return {
    async execute(call, options) {
      const decision = options?.forceAllow ? "allow" : policy.decide(call.name, call.input);
      if (decision === "deny") {
        audit?.record({
          action: "tool_denied",
          toolName: call.name,
          toolCallId: call.id,
          status: "deny"
        });
        return {
          id: call.id,
          name: call.name,
          output: { error: "tool_denied" },
          isError: true
        };
      }
      if (decision === "prompt") {
        const approval = approvals?.add({ toolName: call.name, input: call.input }) ?? null;
        audit?.record({
          action: "tool_prompted",
          toolName: call.name,
          toolCallId: call.id,
          approvalId: approval?.id,
          status: "prompt"
        });
        return {
          id: call.id,
          name: call.name,
          output: { error: "approval_required", approvalId: approval?.id },
          isError: true
        };
      }
      if (sandbox) {
        const sandboxCheck = checkSandbox(sandbox, call.name, call.input);
        if (!sandboxCheck.ok) {
          audit?.record({
            action: "tool_denied",
            toolName: call.name,
            toolCallId: call.id,
            status: "sandbox"
          });
          return {
            id: call.id,
            name: call.name,
            output: { error: "sandbox_violation", reason: sandboxCheck.reason },
            isError: true
          };
        }
      }
      audit?.record({
        action: "tool_execute",
        toolName: call.name,
        toolCallId: call.id,
        status: "start"
      });
      const result = await registry.execute(call);
      audit?.record({
        action: "tool_execute",
        toolName: call.name,
        toolCallId: call.id,
        status: result.isError ? "error" : "ok"
      });
      return result;
    }
  };
}
