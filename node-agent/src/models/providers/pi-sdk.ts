import fs from "node:fs";
import path from "node:path";
import type { ModelProvider, ModelRunParams, ModelRunResult, ModelMessage } from "../types.js";
import type { Config } from "../../config/schema.js";
import type { ToolRegistry } from "../../tools/registry.js";
import type { ToolPolicy } from "../../tools/policy.js";
import { createToolRunner } from "../../tools/runner.js";
import { toPiAgentTools } from "../../tools/pi-adapter.js";

export function createPiSdkProvider(params: {
  config: Config;
  providerId: "anthropic" | "openai";
  toolRegistry: ToolRegistry;
  toolPolicy: ToolPolicy;
}): ModelProvider | null {
  const providerConfig = params.config.models.providers[params.providerId];
  if (!providerConfig) return null;

  return {
    name: params.providerId,
    async run(runParams: ModelRunParams): Promise<ModelRunResult> {
      const sdk = await loadSdk();
      if (!sdk) {
        throw new Error("pi-sdk dependencies unavailable");
      }

      const workspaceDir = runParams.workspaceDir ?? process.cwd();
      const agentDir = resolveAgentDir(params.config);
      const sessionKey = runParams.sessionKey ?? "default";
      const sessionsDir = resolveSessionsDir(params.config, agentDir);
      const sessionFile = path.join(sessionsDir, `${sessionKey}.jsonl`);
      ensureDir(sessionsDir);
      const systemPrompt = extractSystemPrompt(runParams.messages);
      const userPrompt = extractLatestUserPrompt(runParams.messages);

      const authStorage = sdk.discoverAuthStorage(agentDir);
      const modelRegistry = sdk.discoverModels(authStorage, agentDir);
      const modelId = providerConfig.model;
      const model = modelRegistry.find(params.providerId, modelId) ??
        buildFallbackModel(params.providerId, modelId);

      const sessionManager = sdk.SessionManager.open(sessionFile);
      const settingsManager = sdk.SettingsManager.create(workspaceDir, agentDir);

      const toolRunner = createToolRunner(params.toolRegistry, params.toolPolicy);
      const customTools = toPiAgentTools(params.toolRegistry, toolRunner);

      const { session } = await sdk.createAgentSession({
        cwd: workspaceDir,
        agentDir,
        authStorage,
        modelRegistry,
        model,
        systemPrompt,
        tools: [],
        customTools,
        sessionManager,
        settingsManager,
        skills: [],
        contextFiles: [],
        additionalExtensionPaths: []
      });

      if (!session) {
        throw new Error("pi-sdk session missing");
      }

      if (userPrompt) {
        await session.prompt(userPrompt);
      }

      const text = extractAssistantText(session.messages ?? []);
      return { text, toolCalls: [] };
    }
  };
}

async function loadSdk(): Promise<{
  createAgentSession: any;
  discoverAuthStorage: any;
  discoverModels: any;
  SessionManager: any;
  SettingsManager: any;
} | null> {
  try {
    const codingAgent = await import("@mariozechner/pi-coding-agent");
    return {
      createAgentSession: codingAgent.createAgentSession,
      discoverAuthStorage: codingAgent.discoverAuthStorage,
      discoverModels: codingAgent.discoverModels,
      SessionManager: codingAgent.SessionManager,
      SettingsManager: codingAgent.SettingsManager
    };
  } catch {
    return null;
  }
}

function resolveAgentDir(config: Config): string {
  return path.join(config.dataDir, "agents", config.agentId);
}

function resolveSessionsDir(config: Config, agentDir: string): string {
  const configured = config.sessions?.dir;
  if (configured && configured.trim().length > 0) return configured;
  return path.join(agentDir, "sessions");
}

function ensureDir(dirPath: string): void {
  try {
    if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
  } catch {
    // Best effort; pi-coding-agent will attempt to create if needed.
  }
}

function extractSystemPrompt(messages: ModelMessage[]): string | undefined {
  const parts = messages.filter((msg) => msg.role === "system").map((msg) => msg.content.trim());
  if (parts.length === 0) return undefined;
  return parts.join("\n\n");
}

function extractLatestUserPrompt(messages: ModelMessage[]): string {
  const last = [...messages].reverse().find((msg) => msg.role === "user");
  return last?.content ?? "";
}

function extractAssistantText(messages: any[]): string {
  const lastAssistant = [...messages].reverse().find((msg) => msg?.role === "assistant");
  if (!lastAssistant) return "";
  const content = lastAssistant.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((part) => part && part.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("")
      .trim();
  }
  return "";
}

function buildFallbackModel(provider: "anthropic" | "openai", modelId: string): any {
  const api = provider === "anthropic" ? "anthropic-messages" : "openai-responses";
  return {
    id: modelId,
    name: modelId,
    api,
    provider,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 200000,
    maxTokens: 200000
  };
}
