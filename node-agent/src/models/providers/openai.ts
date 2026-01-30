import type { ModelProvider, ModelRunParams, ModelRunResult, TokenUsage } from "../types.js";
import { normalizeUsage } from "../types.js";
import type { ToolCall, ToolDefinition } from "../../tools/types.js";
import type { Config } from "../../config/schema.js";
import type { AuthProfileManager, ResolvedAuthProfile, ProviderAuthConfig } from "../auth-profiles.js";
import { normalizeToolDefinitions } from "../../tools/schema-normalizer.js";
import { ProviderRequestError, classifyProviderError, inferProviderErrorReason, shouldRotateAuthProfile } from "../provider-errors.js";

export type OpenAIProviderConfig = {
  apiKey?: string;
  apiKeys?: string[];
  authProfiles?: string[];
  authMode?: "bearer";
  baseUrl: string;
  model: string;
  maxOutputTokens: number;
};

export function createOpenAIProvider(config: Config, authManager?: AuthProfileManager): ModelProvider | null {
  const providerConfig = config.models.providers.openai;
  if (!providerConfig) return null;
  if (authManager) {
    if (!authManager.hasProfiles("openai", providerConfig as ProviderAuthConfig)) return null;
  } else {
    const initialProfiles = resolveAuthProfiles("openai", providerConfig);
    if (initialProfiles.length === 0) return null;
  }

  return {
    name: "openai",
    async run(params: ModelRunParams): Promise<ModelRunResult> {
      const input = buildInput(params);
      const tools = buildTools(normalizeToolDefinitions("openai", params.tools));
      const profiles = authManager
        ? await authManager.getOrderedProfiles("openai", providerConfig as ProviderAuthConfig)
        : resolveAuthProfiles("openai", providerConfig);
      if (profiles.length === 0) {
        throw new Error("openai auth profiles missing");
      }

      let lastError: unknown;
      for (const profile of profiles) {
        try {
          const response = await fetchJson(`${providerConfig.baseUrl}/responses`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...buildHeaders(profile)
            },
            body: JSON.stringify({
              model: providerConfig.model,
              input,
              tools,
              max_output_tokens: providerConfig.maxOutputTokens
            })
          });

          authManager?.markUsed(profile.id);
          const outputItems = Array.isArray(response.output) ? response.output : [];
          const toolCalls = extractToolCalls(outputItems);
          const text = extractText(outputItems);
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

      throw lastError ?? new Error("openai request failed");
    }
  };
}

function buildInput(params: ModelRunParams): Array<Record<string, unknown>> {
  const items: Array<Record<string, unknown>> = [];
  for (const message of params.messages) {
    if (message.role === "tool") {
      const toolPayload = safeParse(message.content);
      if (toolPayload && toolPayload.id) {
        items.push({
          type: "function_call_output",
          call_id: toolPayload.id,
          output: stringifyToolOutput(toolPayload.output)
        });
      }
      continue;
    }

    items.push({
      role: message.role,
      content: message.content
    });
  }
  return items;
}

function buildTools(defs: ToolDefinition[]): Array<Record<string, unknown>> {
  return defs.map((tool) => ({
    type: "function",
    name: tool.name,
    description: tool.description ?? "",
    parameters: tool.parameters
  }));
}

function extractToolCalls(outputItems: Array<Record<string, unknown>>): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const item of outputItems) {
    if (item.type !== "function_call") continue;
    const id = String(item.call_id ?? "");
    const name = String(item.name ?? "");
    const args = parseArgs(item.arguments);
    if (!id || !name) continue;
    calls.push({ id, name, input: args });
  }
  return calls;
}

function extractText(outputItems: Array<Record<string, unknown>>): string {
  const chunks: string[] = [];
  for (const item of outputItems) {
    if (item.type !== "message") continue;
    const content = Array.isArray(item.content) ? item.content : [];
    for (const part of content) {
      if (part && part.type === "output_text" && typeof part.text === "string") {
        chunks.push(part.text);
      }
    }
  }
  return chunks.join("").trim();
}

function extractUsage(response: Record<string, unknown>): TokenUsage | undefined {
  const usage = response.usage as Record<string, unknown> | undefined;
  if (!usage) return undefined;
  // OpenAI Responses API uses input_tokens/output_tokens
  return normalizeUsage({
    input: usage.input_tokens ?? usage.prompt_tokens,
    output: usage.output_tokens ?? usage.completion_tokens,
    total: usage.total_tokens
  });
}

function parseArgs(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw !== "string") return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { _raw: raw };
  }
}

function buildHeaders(profile: ResolvedAuthProfile): Record<string, string> {
  const headers: Record<string, string> = { ...(profile.headers ?? {}) };
  if (!headers.Authorization) {
    const token = profile.accessToken ?? profile.apiKey ?? "";
    if (token) {
      const tokenType = profile.tokenType ?? "Bearer";
      headers.Authorization = `${tokenType} ${token}`;
    }
  }
  return headers;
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

async function fetchJson(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text();
    const reason = inferProviderErrorReason(res.status, text);
    throw new ProviderRequestError({
      provider: "openai",
      status: res.status,
      body: text,
      reason,
      message: `openai request failed (${res.status}): ${text}`
    });
  }
  return res.json();
}

function resolveAuthProfiles(provider: string, providerConfig: OpenAIProviderConfig): ResolvedAuthProfile[] {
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
