import type { Config } from "../config/schema.js";
import type { ToolRegistry } from "../tools/registry.js";
import { createToolRunner } from "../tools/runner.js";
import type { ToolPolicy } from "../tools/policy.js";
import type { ProviderRegistry } from "../models/providers.js";
import type { AgentMessage, AgentRunResult } from "./harness.js";
import type { StreamEvent } from "../models/types.js";
import { runAgent } from "./harness.js";
import type { AgentRuntime } from "./runtime.js";
import { isRetryableProviderError } from "../models/provider-errors.js";
import { resolveWorkspaceDir, loadWorkspaceSystemPrompt } from "../workspace/index.js";

export type AgentRunContext = {
  config: Config;
  runtime: AgentRuntime;
  providerRegistry: ProviderRegistry;
  toolRegistry: ToolRegistry;
  toolPolicy: ToolPolicy;
  authManager?: import("../models/auth-profiles.js").AuthProfileManager;
  approvals?: import("../approvals/store.js").ApprovalStore;
  audit?: import("../security/audit-log.js").AuditLogger;
};

export async function runAgentTurn(
  ctx: AgentRunContext,
  messages: AgentMessage[],
  options?: { sessionKey?: string; workspaceDir?: string; onStream?: (event: StreamEvent) => void }
): Promise<AgentRunResult> {
  const toolRunner = createToolRunner(
    ctx.toolRegistry,
    ctx.toolPolicy,
    ctx.approvals,
    ctx.audit,
    ctx.config.sandbox
  );
  const workspaceDir = resolveWorkspaceDir(ctx.config, options?.workspaceDir);
  const workspacePrompt = loadWorkspaceSystemPrompt(workspaceDir);
  const mergedMessages = workspacePrompt
    ? [{ role: "system", content: workspacePrompt }, ...messages]
    : messages;
  const providers = selectProviderOrder(ctx.config, ctx.providerRegistry);
  let lastError: unknown;

  for (const provider of providers) {
    try {
      return await runAgent({
        runtime: ctx.runtime,
        provider,
        toolRunner,
        tools: ctx.toolRegistry.list(),
        messages: mergedMessages as AgentMessage[],
        sessionKey: options?.sessionKey,
        workspaceDir,
        onStream: options?.onStream
      });
    } catch (err) {
      lastError = err;
      if (!isRetryableError(err)) {
        throw err;
      }
    }
  }

  throw lastError;
}

function selectProviderOrder(config: Config, registry: ProviderRegistry) {
  const order: string[] = [];

  // Use preset-based ordering if presets are configured
  if (config.models.presets && Object.keys(config.models.presets).length > 0) {
    const { resolveActivePreset, getProviderOrderFromPreset } = require("../models/preset-resolver.js");
    const preset = resolveActivePreset(config);
    order.push(...getProviderOrderFromPreset(preset));
  } else {
    // Legacy: use defaultProvider + fallbackProviders
    if (config.models.defaultProvider) order.push(config.models.defaultProvider);
    order.push(...config.models.fallbackProviders);
  }

  const providers: typeof registry.list = registry.list.bind(registry);
  const seen = new Set<string>();
  const resolved = [];

  for (const id of order) {
    const provider = registry.get(id);
    if (provider && !seen.has(provider.name)) {
      resolved.push(provider);
      seen.add(provider.name);
    }
  }

  for (const provider of providers()) {
    if (!seen.has(provider.name)) {
      resolved.push(provider);
      seen.add(provider.name);
    }
  }

  return resolved;
}

function isRetryableError(err: unknown): boolean {
  if (isRetryableProviderError(err)) return true;
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    message.includes("rate limit") ||
    message.includes("429") ||
    message.includes("too many requests") ||
    message.includes("overloaded") ||
    message.includes("temporarily unavailable")
  );
}
