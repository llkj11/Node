import type { ModelProvider, ModelRunParams, ModelRunResult } from "../types.js";
import type { ToolCall, ToolDefinition } from "../../tools/types.js";
import type { Config } from "../../config/schema.js";
import type { AuthProfileManager, ResolvedAuthProfile, ProviderAuthConfig } from "../auth-profiles.js";
import { normalizeToolDefinitions } from "../../tools/schema-normalizer.js";
import { ProviderRequestError, classifyProviderError, inferProviderErrorReason, shouldRotateAuthProfile } from "../provider-errors.js";

export type OpenRouterProviderConfig = {
  apiKey?: string;
  apiKeys?: string[];
  authProfiles?: string[];
  authMode?: "bearer";
  baseUrl: string;
  model: string;
  maxOutputTokens: number;
  appUrl?: string;
  appName?: string;
};

export function createOpenRouterProvider(config: Config, authManager?: AuthProfileManager): ModelProvider | null {
  const providerConfig = config.models.providers.openrouter;
  if (!providerConfig) return null;
  if (authManager) {
    if (!authManager.hasProfiles("openrouter", providerConfig as ProviderAuthConfig)) return null;
  } else {
    const initialProfiles = resolveAuthProfiles("openrouter", providerConfig);
    if (initialProfiles.length === 0) return null;
  }

  return {
    name: "openrouter",
    async run(params: ModelRunParams): Promise<ModelRunResult> {
      const messages = buildMessages(params);
      const tools = buildTools(normalizeToolDefinitions("openrouter", params.tools));
      const profiles = authManager
        ? await authManager.getOrderedProfiles("openrouter", providerConfig as ProviderAuthConfig)
        : resolveAuthProfiles("openrouter", providerConfig);
      if (profiles.length === 0) {
        throw new Error("openrouter auth profiles missing");
      }

      let lastError: unknown;
      for (const profile of profiles) {
        try {
          const headers = buildHeaders(profile, providerConfig);
          const response = await fetchJson(`${providerConfig.baseUrl.replace(/\\/+$/g, "")}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...headers
            },
            body: JSON.stringify({
              model: providerConfig.model,
              messages,
              tools,
              max_tokens: providerConfig.maxOutputTokens
            })
          });

          authManager?.markUsed(profile.id);
          const message = response.choices?.[0]?.message ?? {};
          const toolCalls = extractToolCalls(message.tool_calls ?? []);
          const text = extractText(message.content);
          return { text, toolCalls };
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

      throw lastError ?? new Error("openrouter request failed");
    }
  };
}

function buildMessages(params: ModelRunParams): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  for (const message of params.messages) {
    if (message.role === "tool") {
      const toolPayload = safeParse(message.content);
      if (toolPayload?.id) {
        messages.push({
          role: "tool",
          tool_call_id: toolPayload.id,
          content: stringifyToolOutput(toolPayload.output)
        });
      }
      continue;
    }

    messages.push({
      role: message.role,
      content: message.content
    });
  }
  return messages;
}

function buildTools(defs: ToolDefinition[]): Array<Record<string, unknown>> | undefined {
  if (!defs.length) return undefined;
  return defs.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description ?? "",
      parameters: tool.parameters
    }
  }));
}

function extractToolCalls(entries: Array<Record<string, unknown>>): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const entry of entries) {
    const id = String(entry.id ?? "");
    const fn = entry.function as { name?: string; arguments?: unknown } | undefined;
    if (!id || !fn?.name) continue;
    const args = parseArgs(fn.arguments);
    calls.push({ id, name: fn.name, input: args });
  }
  return calls;
}

function extractText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content.filter((part) => typeof part === "string").join("").trim();
  }
  return "";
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

function buildHeaders(profile: ResolvedAuthProfile, config: OpenRouterProviderConfig): Record<string, string> {
  const headers: Record<string, string> = { ...(profile.headers ?? {}) };
  if (!headers.Authorization) {
    const token = profile.accessToken ?? profile.apiKey ?? "";
    if (token) {
      const tokenType = profile.tokenType ?? "Bearer";
      headers.Authorization = `${tokenType} ${token}`;
    }
  }
  if (config.appUrl && !headers["HTTP-Referer"]) headers["HTTP-Referer"] = config.appUrl;
  if (config.appName && !headers["X-Title"]) headers["X-Title"] = config.appName;
  return headers;
}

async function fetchJson(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text();
    const reason = inferProviderErrorReason(res.status, text);
    throw new ProviderRequestError({
      provider: "openrouter",
      status: res.status,
      body: text,
      reason,
      message: `openrouter request failed (${res.status}): ${text}`
    });
  }
  return res.json();
}

function resolveAuthProfiles(provider: string, providerConfig: OpenRouterProviderConfig): ResolvedAuthProfile[] {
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
