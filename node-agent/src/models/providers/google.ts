import { randomUUID } from "node:crypto";
import type { ModelProvider, ModelRunParams, ModelRunResult, TokenUsage } from "../types.js";
import { normalizeUsage } from "../types.js";
import type { ToolCall, ToolDefinition } from "../../tools/types.js";
import type { Config } from "../../config/schema.js";
import type { AuthProfileManager, ResolvedAuthProfile, ProviderAuthConfig } from "../auth-profiles.js";
import { normalizeToolDefinitions } from "../../tools/schema-normalizer.js";
import { ProviderRequestError, classifyProviderError, inferProviderErrorReason, shouldRotateAuthProfile } from "../provider-errors.js";

export type GoogleProviderConfig = {
  apiKey?: string;
  apiKeys?: string[];
  authProfiles?: string[];
  authMode?: "x-goog-api-key" | "query" | "bearer";
  baseUrl: string;
  model: string;
  maxOutputTokens: number;
};

export function createGoogleProvider(config: Config, authManager?: AuthProfileManager): ModelProvider | null {
  const providerConfig = config.models.providers.google;
  if (!providerConfig) return null;
  if (authManager) {
    if (!authManager.hasProfiles("google", providerConfig as ProviderAuthConfig)) return null;
  } else {
    const initialProfiles = resolveAuthProfiles("google", providerConfig);
    if (initialProfiles.length === 0) return null;
  }

  return {
    name: "google",
    async run(params: ModelRunParams): Promise<ModelRunResult> {
      const { systemInstruction, contents } = buildContents(params);
      const tools = buildTools(normalizeToolDefinitions("google", params.tools));
      const profiles = authManager
        ? await authManager.getOrderedProfiles("google", providerConfig as ProviderAuthConfig)
        : resolveAuthProfiles("google", providerConfig);
      if (profiles.length === 0) {
        throw new Error("google auth profiles missing");
      }

      let lastError: unknown;
      for (const profile of profiles) {
        try {
          const { headers, query } = buildAuth(profile, providerConfig);
          const url = buildGenerateContentUrl(providerConfig.baseUrl, providerConfig.model, query);

          const response = await fetchJson(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...headers
            },
            body: JSON.stringify({
              ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
              contents,
              tools,
              generationConfig: { maxOutputTokens: providerConfig.maxOutputTokens }
            })
          });

          authManager?.markUsed(profile.id);
          const candidates = Array.isArray(response.candidates) ? response.candidates : [];
          const parts = candidates[0]?.content?.parts ?? [];
          const toolCalls = extractToolCalls(parts);
          const text = extractText(parts);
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

      throw lastError ?? new Error("google request failed");
    }
  };
}

function buildContents(
  params: ModelRunParams
): { systemInstruction?: { parts: Array<{ text: string }> }; contents: Array<Record<string, unknown>> } {
  const systemParts: string[] = [];
  const contents: Array<Record<string, unknown>> = [];

  for (const message of params.messages) {
    if (message.role === "system") {
      if (message.content.trim()) systemParts.push(message.content.trim());
      continue;
    }

    if (message.role === "tool") {
      const toolPayload = safeParse(message.content);
      if (toolPayload?.name && toolPayload.id) {
        contents.push({
          role: "user",
          parts: [
            {
              functionResponse: {
                name: toolPayload.name,
                response: toolPayload.output ?? {}
              }
            }
          ]
        });
      } else if (message.content.trim()) {
        contents.push({ role: "user", parts: [{ text: message.content }] });
      }
      continue;
    }

    const role = message.role === "assistant" ? "model" : "user";
    if (!message.content.trim()) continue;
    contents.push({
      role,
      parts: [{ text: message.content }]
    });
  }

  const systemInstruction = systemParts.length
    ? {
      parts: [{ text: systemParts.join("\n\n") }]
    }
    : undefined;

  return { systemInstruction, contents };
}

function buildTools(defs: ToolDefinition[]): Array<Record<string, unknown>> | undefined {
  if (!defs.length) return undefined;
  return [
    {
      functionDeclarations: defs.map((tool) => ({
        name: tool.name,
        description: tool.description ?? "",
        parameters: tool.parameters
      }))
    }
  ];
}

function extractToolCalls(parts: Array<Record<string, unknown>>): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const part of parts) {
    const call = part.functionCall as { name?: string; args?: unknown } | undefined;
    if (!call?.name) continue;
    const args = parseArgs(call.args);
    calls.push({ id: randomUUID(), name: call.name, input: args });
  }
  return calls;
}

function extractText(parts: Array<Record<string, unknown>>): string {
  const chunks: string[] = [];
  for (const part of parts) {
    if (typeof part.text === "string") chunks.push(part.text);
  }
  return chunks.join("").trim();
}

function extractUsage(response: Record<string, unknown>): TokenUsage | undefined {
  const metadata = response.usageMetadata as Record<string, unknown> | undefined;
  if (!metadata) return undefined;
  // Gemini uses promptTokenCount/candidatesTokenCount
  return normalizeUsage({
    input: metadata.promptTokenCount,
    output: metadata.candidatesTokenCount,
    total: metadata.totalTokenCount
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

function safeParse(input: string): { id?: string; name?: string; output?: unknown } | null {
  try {
    return JSON.parse(input) as { id?: string; name?: string; output?: unknown };
  } catch {
    return null;
  }
}

function buildGenerateContentUrl(baseUrl: string, model: string, query: Record<string, string>): string {
  const trimmed = baseUrl.replace(/\/+$/g, "");
  const withModel = trimmed.includes(":generateContent")
    ? trimmed
    : trimmed.endsWith(`/models/${model}`)
      ? `${trimmed}:generateContent`
      : `${trimmed}/models/${model}:generateContent`;
  const queryString = buildQuery(query);
  return queryString ? `${withModel}?${queryString}` : withModel;
}

function buildQuery(params: Record<string, string>): string {
  const entries = Object.entries(params).filter(([, value]) => value);
  if (!entries.length) return "";
  return entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
}

function buildAuth(
  profile: ResolvedAuthProfile,
  providerConfig: GoogleProviderConfig
): { headers: Record<string, string>; query: Record<string, string> } {
  const headers: Record<string, string> = { ...(profile.headers ?? {}) };
  const query: Record<string, string> = { ...(profile.query ?? {}) };
  const mode = providerConfig.authMode ?? "x-goog-api-key";

  if (profile.type === "api-key") {
    const key = profile.apiKey ?? "";
    if (mode === "query") {
      if (!query.key) query.key = key;
    } else if (mode === "bearer") {
      if (!headers.Authorization && key) {
        headers.Authorization = `Bearer ${key}`;
      }
    } else if (!headers["x-goog-api-key"] && key) {
      headers["x-goog-api-key"] = key;
    }
  } else {
    const token = profile.accessToken ?? "";
    const tokenType = profile.tokenType ?? "Bearer";
    if (!headers.Authorization && token) {
      headers.Authorization = `${tokenType} ${token}`;
    }
  }

  return { headers, query };
}

async function fetchJson(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text();
    const reason = inferProviderErrorReason(res.status, text);
    throw new ProviderRequestError({
      provider: "google",
      status: res.status,
      body: text,
      reason,
      message: `google request failed (${res.status}): ${text}`
    });
  }
  return res.json();
}

function resolveAuthProfiles(provider: string, providerConfig: GoogleProviderConfig): ResolvedAuthProfile[] {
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
