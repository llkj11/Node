import type { ModelProvider, ModelRunParams, ModelRunResult, TokenUsage } from "../types.js";
import { normalizeUsage } from "../types.js";
import type { ToolCall, ToolDefinition } from "../../tools/types.js";
import type { Config } from "../../config/schema.js";
import type { AuthProfileManager, ResolvedAuthProfile, ProviderAuthConfig } from "../auth-profiles.js";
import { normalizeToolDefinitions } from "../../tools/schema-normalizer.js";
import { ProviderRequestError, classifyProviderError, inferProviderErrorReason, shouldRotateAuthProfile } from "../provider-errors.js";

export type AnthropicProviderConfig = {
  apiKey?: string;
  apiKeys?: string[];
  authProfiles?: string[];
  authMode?: "api-key" | "bearer";
  baseUrl: string;
  model: string;
  maxOutputTokens: number;
};

const ANTHROPIC_VERSION = "2023-06-01";

export function createAnthropicProvider(config: Config, authManager?: AuthProfileManager): ModelProvider | null {
  const providerConfig = config.models.providers.anthropic;
  if (!providerConfig) return null;
  if (authManager) {
    if (!authManager.hasProfiles("anthropic", providerConfig as ProviderAuthConfig)) return null;
  } else {
    const initialProfiles = resolveAuthProfiles("anthropic", providerConfig);
    if (initialProfiles.length === 0) return null;
  }

  return {
    name: "anthropic",
    async run(params: ModelRunParams): Promise<ModelRunResult> {
      const { system, messages } = buildMessages(params);
      const tools = buildTools(normalizeToolDefinitions("anthropic", params.tools));
      const profiles = authManager
        ? await authManager.getOrderedProfiles("anthropic", providerConfig as ProviderAuthConfig)
        : resolveAuthProfiles("anthropic", providerConfig);
      if (profiles.length === 0) {
        throw new Error("anthropic auth profiles missing");
      }

      let lastError: unknown;
      for (const profile of profiles) {
        try {
          const response = await fetchJson(`${providerConfig.baseUrl}/messages`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "anthropic-version": ANTHROPIC_VERSION,
              ...buildHeaders(profile, providerConfig)
            },
            body: JSON.stringify({
              model: providerConfig.model,
              max_tokens: providerConfig.maxOutputTokens,
              system,
              messages,
              tools
            })
          });

          authManager?.markUsed(profile.id);
          const content = Array.isArray(response.content) ? response.content : [];
          const toolCalls = extractToolCalls(content);
          const text = extractText(content);
          const usage = extractUsage(response);
          return { text, toolCalls, usage, model: providerConfig.model };
        } catch (err) {
          lastError = err;
          const reason = classifyProviderError(err);
          if (authManager && shouldRotateAuthProfile(reason)) {
            authManager.markFailure(profile.id, reason);
            continue;
          }
          throw err;
        }
      }

      throw lastError ?? new Error("anthropic request failed");
    }
  };
}

function buildMessages(params: ModelRunParams): { system: string | undefined; messages: Array<Record<string, unknown>> } {
  const systemParts: string[] = [];
  const messages: Array<Record<string, unknown>> = [];

  for (const message of params.messages) {
    if (message.role === "system") {
      systemParts.push(message.content);
      continue;
    }

    if (message.role === "tool") {
      const toolPayload = safeParse(message.content);
      if (toolPayload?.id) {
        messages.push({
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: toolPayload.id,
              content: stringifyToolOutput(toolPayload.output)
            }
          ]
        });
      }
      continue;
    }

    messages.push({
      role: message.role,
      content: [{ type: "text", text: message.content }]
    });
  }

  return { system: systemParts.length ? systemParts.join("\n\n") : undefined, messages };
}

function buildTools(defs: ToolDefinition[]): Array<Record<string, unknown>> {
  return defs.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    input_schema: tool.parameters
  }));
}

function extractToolCalls(content: Array<Record<string, unknown>>): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const block of content) {
    if (block.type !== "tool_use") continue;
    const id = String(block.id ?? "");
    const name = String(block.name ?? "");
    const input = typeof block.input === "object" && block.input ? (block.input as Record<string, unknown>) : {};
    if (!id || !name) continue;
    calls.push({ id, name, input });
  }
  return calls;
}

function extractText(content: Array<Record<string, unknown>>): string {
  const chunks: string[] = [];
  for (const block of content) {
    if (block.type === "text" && typeof block.text === "string") {
      chunks.push(block.text);
    }
  }
  return chunks.join("").trim();
}

function extractUsage(response: Record<string, unknown>): TokenUsage | undefined {
  const usage = response.usage as Record<string, unknown> | undefined;
  if (!usage) return undefined;
  return normalizeUsage({
    input: usage.input_tokens,
    output: usage.output_tokens,
    cacheRead: usage.cache_read_input_tokens,
    cacheWrite: usage.cache_creation_input_tokens
  });
}

function safeParse(input: string): { id?: string; output?: unknown } | null {
  try {
    return JSON.parse(input) as { id?: string; output?: unknown };
  } catch {
    return null;
  }
}

function stringifyToolOutput(output: unknown): string {
  if (typeof output === "string") return output;
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}

function buildHeaders(profile: ResolvedAuthProfile, providerConfig: AnthropicProviderConfig): Record<string, string> {
  const headers: Record<string, string> = { ...(profile.headers ?? {}) };
  const authMode = providerConfig.authMode ?? "api-key";
  if (authMode === "bearer" || profile.type !== "api-key") {
    if (!headers.Authorization) {
      const token = profile.accessToken ?? profile.apiKey ?? "";
      if (token) {
        const tokenType = profile.tokenType ?? "Bearer";
        headers.Authorization = `${tokenType} ${token}`;
      }
    }
  } else if (!headers["x-api-key"]) {
    const apiKey = profile.apiKey ?? profile.accessToken ?? "";
    if (apiKey) headers["x-api-key"] = apiKey;
  }
  return headers;
}

async function fetchJson(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text();
    const reason = inferProviderErrorReason(res.status, text);
    throw new ProviderRequestError({
      provider: "anthropic",
      status: res.status,
      body: text,
      reason,
      message: `anthropic request failed (${res.status}): ${text}`
    });
  }
  return res.json();
}

function resolveAuthProfiles(provider: string, providerConfig: AnthropicProviderConfig): ResolvedAuthProfile[] {
  const apiKey = providerConfig.apiKey?.trim();
  if (!apiKey) return [];
  return [
    {
      id: `config:${provider}:primary`,
      provider,
      type: "api-key",
      apiKey,
      source: "config"
    }
  ];
}
