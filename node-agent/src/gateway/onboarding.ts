import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import JSON5 from "json5";
import type { Config } from "../config/schema.js";
import type { AuthProfileManager } from "../models/auth-profiles.js";
import { expandHome } from "../utils/config.js";

export type WizardStep = {
  id: string;
  type: "info" | "form" | "summary";
  title: string;
  description?: string;
  options?: Array<Record<string, unknown>>;
  fields?: Array<Record<string, unknown>>;
  summary?: Record<string, unknown>;
};

export type WizardResponse = {
  sessionId: string;
  done: boolean;
  step?: WizardStep;
  status?: Record<string, unknown>;
  error?: string;
};

export type WizardAnswer = {
  stepId?: string;
  value?: unknown;
};

export type WizardController = {
  start: (params?: { mode?: "local" | "remote"; workspace?: string }) => Promise<WizardResponse>;
  next: (params: { sessionId: string; answer?: WizardAnswer }) => Promise<WizardResponse>;
  status: (params: { sessionId: string }) => WizardResponse;
  cancel: (params: { sessionId: string }) => WizardResponse;
};

type WizardSession = {
  id: string;
  stepIndex: number;
  createdAt: number;
  updatedAt: number;
  data: {
    authSyncResult?: { updated: string[]; skipped: string[] };
    profiles?: Array<{ id: string; provider: string; type: string; label?: string; expiresAt?: number }>;
    configPath?: string;
    configUpdated?: boolean;
  };
};

const STEP_ORDER = ["auth_sync", "provider_select", "finish"] as const;
const PROVIDER_LABELS: Record<string, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI (Codex/OAI)",
  google: "Google (Gemini)",
  openrouter: "OpenRouter"
};

export function createOnboardingWizard(options: {
  config: Config;
  authManager?: AuthProfileManager;
}): WizardController {
  const sessions = new Map<string, WizardSession>();

  return {
    async start() {
      const session: WizardSession = {
        id: randomUUID(),
        stepIndex: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        data: {}
      };

      if (options.authManager) {
        session.data.authSyncResult = await options.authManager.syncExternalCredentials();
        session.data.profiles = options.authManager.listProfiles();
      }
      session.data.configPath = resolveConfigPath(options.config);
      sessions.set(session.id, session);
      return buildResponse(session, options.config, options.authManager);
    },
    async next({ sessionId, answer }) {
      const session = sessions.get(sessionId);
      if (!session) {
        return { sessionId, done: true, error: "session_not_found" };
      }
      session.updatedAt = Date.now();
      const stepId = STEP_ORDER[session.stepIndex];

      if (stepId === "provider_select") {
        const selection = normalizeProviderSelection(answer?.value);
        if (selection.defaultProvider || selection.fallbackProviders.length) {
          const result = updateConfigFile(options.config, selection.defaultProvider, selection.fallbackProviders);
          session.data.configPath = result.path;
          session.data.configUpdated = result.updated;
        }
      }

      session.stepIndex += 1;
      if (session.stepIndex >= STEP_ORDER.length) {
        sessions.delete(session.id);
        return {
          sessionId: session.id,
          done: true,
          status: buildSummary(session)
        };
      }

      return buildResponse(session, options.config, options.authManager);
    },
    status({ sessionId }) {
      const session = sessions.get(sessionId);
      if (!session) {
        return { sessionId, done: true, error: "session_not_found" };
      }
      return buildResponse(session, options.config, options.authManager);
    },
    cancel({ sessionId }) {
      const existed = sessions.delete(sessionId);
      return {
        sessionId,
        done: true,
        status: { cancelled: existed }
      };
    }
  };
}

function buildResponse(
  session: WizardSession,
  config: Config,
  authManager?: AuthProfileManager
): WizardResponse {
  const stepId = STEP_ORDER[session.stepIndex];
  if (!stepId) {
    return { sessionId: session.id, done: true, status: buildSummary(session) };
  }
  return {
    sessionId: session.id,
    done: false,
    step: buildStep(stepId, session, config, authManager)
  };
}

function buildStep(
  stepId: (typeof STEP_ORDER)[number],
  session: WizardSession,
  config: Config,
  authManager?: AuthProfileManager
): WizardStep {
  if (stepId === "auth_sync") {
    const result = session.data.authSyncResult ?? { updated: [], skipped: [] };
    const profiles = session.data.profiles ?? authManager?.listProfiles() ?? [];
    return {
      id: "auth_sync",
      type: "info",
      title: "OAuth discovery",
      description:
        "Synced OAuth credentials from local CLIs (Claude, Codex, gcloud). If nothing was found, log in with the CLI and re-run the wizard.",
      summary: {
        updated: result.updated,
        skipped: result.skipped,
        profiles
      }
    };
  }

  if (stepId === "provider_select") {
    const profiles = session.data.profiles ?? authManager?.listProfiles() ?? [];
    const providers = listProviders(profiles, config);
    const options = providers.map((provider) => ({
      value: provider.id,
      label: provider.label,
      available: provider.available,
      note: provider.note ?? ""
    }));

    return {
      id: "provider_select",
      type: "form",
      title: "Pick default provider",
      description: "Choose the default provider and optional fallbacks.",
      options,
      fields: [
        {
          id: "defaultProvider",
          label: "Default provider",
          type: "select",
          options
        },
        {
          id: "fallbackProviders",
          label: "Fallback providers",
          type: "multi-select",
          options
        }
      ]
    };
  }

  return {
    id: "finish",
    type: "summary",
    title: "Onboarding complete",
    description: "Restart the agent if config values were updated.",
    summary: buildSummary(session)
  };
}

function buildSummary(session: WizardSession): Record<string, unknown> {
  return {
    configPath: session.data.configPath,
    configUpdated: session.data.configUpdated ?? false,
    profiles: session.data.profiles ?? []
  };
}

function listProviders(
  profiles: Array<{ provider: string }>,
  config: Config
): Array<{ id: string; label: string; available: boolean; note?: string }> {
  const providers = ["anthropic", "openai", "google", "openrouter"];
  const profileProviders = new Set(profiles.map((profile) => profile.provider.toLowerCase()));

  return providers.map((id) => {
    const available = profileProviders.has(id) || hasInlineAuth(config, id);
    const note = id === "openrouter" ? "Requires API key (no OAuth available)." : undefined;
    return {
      id,
      label: PROVIDER_LABELS[id] ?? id,
      available,
      note
    };
  });
}

function hasInlineAuth(config: Config, provider: string): boolean {
  const providerConfig = config.models.providers[provider as keyof Config["models"]["providers"]];
  if (!providerConfig) return false;
  if (typeof providerConfig.apiKey === "string" && providerConfig.apiKey.trim()) return true;
  if (Array.isArray(providerConfig.apiKeys) && providerConfig.apiKeys.some((key) => key?.trim())) return true;
  return false;
}

function normalizeProviderSelection(value: unknown): {
  defaultProvider?: string;
  fallbackProviders: string[];
} {
  if (typeof value === "string") {
    return { defaultProvider: value, fallbackProviders: [] };
  }
  if (!value || typeof value !== "object") {
    return { fallbackProviders: [] };
  }
  const record = value as Record<string, unknown>;
  const defaultProvider = typeof record.defaultProvider === "string" ? record.defaultProvider : undefined;
  const fallbackRaw = record.fallbackProviders;
  const fallbackProviders = Array.isArray(fallbackRaw)
    ? fallbackRaw.filter((item) => typeof item === "string") as string[]
    : typeof fallbackRaw === "string"
      ? [fallbackRaw]
      : [];
  return { defaultProvider, fallbackProviders };
}

function resolveConfigPath(config: Config): string {
  const envPath = process.env.NODE_AGENT_CONFIG;
  if (envPath && envPath.trim()) return expandHome(envPath.trim());
  return path.join(config.dataDir, "config.json5");
}

function updateConfigFile(
  config: Config,
  defaultProvider?: string,
  fallbackProviders?: string[]
): { updated: boolean; path: string } {
  const configPath = resolveConfigPath(config);
  let data: Record<string, unknown> = {};
  if (fs.existsSync(configPath)) {
    try {
      const raw = fs.readFileSync(configPath, "utf8");
      data = (JSON5.parse(raw) as Record<string, unknown>) ?? {};
    } catch {
      data = {};
    }
  }

  const models = (data.models && typeof data.models === "object" ? data.models : {}) as Record<string, unknown>;
  if (defaultProvider) {
    models.defaultProvider = defaultProvider;
  }
  if (fallbackProviders && fallbackProviders.length) {
    models.fallbackProviders = fallbackProviders;
  }
  data.models = models;

  try {
    const dir = path.dirname(configPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const serializer =
      typeof (JSON5 as any).stringify === "function"
        ? (JSON5 as any).stringify
        : (value: unknown, space?: number) => JSON.stringify(value, null, space);
    const serialized = serializer(data, null, 2);
    fs.writeFileSync(configPath, serialized);
    return { updated: true, path: configPath };
  } catch {
    return { updated: false, path: configPath };
  }
}
