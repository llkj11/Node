import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import JSON5 from "json5";
import type { Config } from "../config/schema.js";
import type { AuthProfileManager } from "../models/auth-profiles.js";
import { expandHome } from "../utils/config.js";
import { loadSkills } from "../skills/loader.js";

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
    selectedProvider?: string;
    selectedFallbacks?: string[];
    selectedModel?: string;
    availableSkills?: Array<{ id: string; name: string; description?: string; enabled: boolean }>;
    enabledSkills?: string[];
  };
};

const STEP_ORDER = ["auth_sync", "provider_select", "model_select", "skills_setup", "finish"] as const;

const PROVIDER_LABELS: Record<string, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI (Codex/OAI)",
  google: "Google (Gemini)",
  openrouter: "OpenRouter"
};

const MODEL_CATALOG: Array<{ provider: string; id: string; name: string; contextWindow?: number }> = [
  // Anthropic
  { provider: "anthropic", id: "claude-sonnet-4-20250514", name: "Claude Sonnet 4", contextWindow: 200000 },
  { provider: "anthropic", id: "claude-opus-4-20250514", name: "Claude Opus 4", contextWindow: 200000 },
  { provider: "anthropic", id: "claude-3-5-sonnet-20241022", name: "Claude 3.5 Sonnet", contextWindow: 200000 },
  // OpenAI
  { provider: "openai", id: "gpt-4.1", name: "GPT-4.1", contextWindow: 1000000 },
  { provider: "openai", id: "o3", name: "o3 (Reasoning)", contextWindow: 200000 },
  { provider: "openai", id: "gpt-4o", name: "GPT-4o", contextWindow: 128000 },
  // Google
  { provider: "google", id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", contextWindow: 2000000 },
  { provider: "google", id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", contextWindow: 1000000 },
  { provider: "google", id: "gemini-2.0-flash", name: "Gemini 2.0 Flash", contextWindow: 1000000 },
  // OpenRouter
  { provider: "openrouter", id: "openai/gpt-4o", name: "GPT-4o (via OpenRouter)", contextWindow: 128000 },
  { provider: "openrouter", id: "anthropic/claude-3.5-sonnet", name: "Claude 3.5 Sonnet (via OpenRouter)", contextWindow: 200000 },
];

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

      // Load available skills
      const skillDirs = options.config.skills?.loadDirs ?? ["~/.node-agent/skills", "./skills"];
      const expandedDirs = skillDirs.map(d => expandHome(d));
      try {
        const skills = await loadSkills(expandedDirs, {});
        session.data.availableSkills = skills.map(s => ({
          id: s.id,
          name: s.metadata.name ?? s.id,
          description: s.metadata.description,
          enabled: true
        }));
      } catch {
        session.data.availableSkills = [];
      }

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

      // Handle answer for current step
      if (stepId === "provider_select") {
        const selection = normalizeProviderSelection(answer?.value);
        session.data.selectedProvider = selection.defaultProvider;
        session.data.selectedFallbacks = selection.fallbackProviders;
      } else if (stepId === "model_select") {
        const selection = normalizeModelSelection(answer?.value);
        session.data.selectedModel = selection.model;
      } else if (stepId === "skills_setup") {
        const selection = normalizeSkillsSelection(answer?.value);
        session.data.enabledSkills = selection.enabledSkills;
      }

      session.stepIndex += 1;
      if (session.stepIndex >= STEP_ORDER.length) {
        // Apply all changes to config
        const result = updateConfigFile(
          options.config,
          session.data.selectedProvider,
          session.data.selectedFallbacks,
          session.data.selectedModel,
          session.data.enabledSkills
        );
        session.data.configPath = result.path;
        session.data.configUpdated = result.updated;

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
      title: "OAuth Discovery",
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
      title: "Pick Default Provider",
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

  if (stepId === "model_select") {
    const profiles = session.data.profiles ?? authManager?.listProfiles() ?? [];
    const profileProviders = new Set(profiles.map(p => p.provider.toLowerCase()));
    const selectedProvider = session.data.selectedProvider;

    // Filter models to show those for selected provider first, then others
    const models = MODEL_CATALOG.map((m) => {
      const hasAuth = profileProviders.has(m.provider) || hasInlineAuth(config, m.provider);
      const isPreferred = m.provider === selectedProvider;
      return {
        value: `${m.provider}/${m.id}`,
        label: m.name,
        available: hasAuth,
        note: m.contextWindow ? `${Math.round(m.contextWindow / 1000)}K context` : "",
        preferred: isPreferred
      };
    }).sort((a, b) => {
      if (a.preferred && !b.preferred) return -1;
      if (!a.preferred && b.preferred) return 1;
      if (a.available && !b.available) return -1;
      if (!a.available && b.available) return 1;
      return 0;
    });

    return {
      id: "model_select",
      type: "form",
      title: "Select Default Model",
      description: "Choose the model to use by default. Models from your selected provider are shown first.",
      options: models,
      fields: [
        {
          id: "model",
          label: "Default model",
          type: "select",
          options: models
        }
      ]
    };
  }

  if (stepId === "skills_setup") {
    const skills = session.data.availableSkills ?? [];

    if (skills.length === 0) {
      return {
        id: "skills_setup",
        type: "info",
        title: "Skills Setup",
        description: "No skills found. You can add skills to ~/.node-agent/skills/ or ./skills/ directories.",
        summary: {
          skillsFound: 0,
          hint: "Skills are markdown files with YAML frontmatter that extend agent capabilities."
        }
      };
    }

    const options = skills.map((s) => ({
      value: s.id,
      label: s.name,
      available: true,
      note: s.description ?? ""
    }));

    return {
      id: "skills_setup",
      type: "form",
      title: "Enable Skills",
      description: `Found ${skills.length} skill(s). Select which ones to enable.`,
      options,
      fields: [
        {
          id: "enabledSkills",
          label: "Enabled skills",
          type: "multi-select",
          options
        }
      ]
    };
  }

  return {
    id: "finish",
    type: "summary",
    title: "Onboarding Complete",
    description: "Restart the agent if config values were updated.",
    summary: buildSummary(session)
  };
}

function buildSummary(session: WizardSession): Record<string, unknown> {
  return {
    configPath: session.data.configPath,
    configUpdated: session.data.configUpdated ?? false,
    profiles: session.data.profiles ?? [],
    selectedProvider: session.data.selectedProvider,
    selectedModel: session.data.selectedModel,
    enabledSkills: session.data.enabledSkills ?? []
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

function normalizeModelSelection(value: unknown): { model?: string } {
  if (typeof value === "string") {
    return { model: value };
  }
  if (!value || typeof value !== "object") {
    return {};
  }
  const record = value as Record<string, unknown>;
  const model = typeof record.model === "string" ? record.model : undefined;
  return { model };
}

function normalizeSkillsSelection(value: unknown): { enabledSkills: string[] } {
  if (Array.isArray(value)) {
    return { enabledSkills: value.filter(v => typeof v === "string") as string[] };
  }
  if (!value || typeof value !== "object") {
    return { enabledSkills: [] };
  }
  const record = value as Record<string, unknown>;
  const enabledSkills = Array.isArray(record.enabledSkills)
    ? record.enabledSkills.filter(v => typeof v === "string") as string[]
    : [];
  return { enabledSkills };
}

function resolveConfigPath(config: Config): string {
  const envPath = process.env.NODE_AGENT_CONFIG;
  if (envPath && envPath.trim()) return expandHome(envPath.trim());
  return path.join(config.dataDir, "config.json5");
}

function updateConfigFile(
  config: Config,
  defaultProvider?: string,
  fallbackProviders?: string[],
  defaultModel?: string,
  enabledSkills?: string[]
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

  // Update default preset with selected model
  if (defaultModel) {
    const presets = (models.presets && typeof models.presets === "object" ? models.presets : {}) as Record<string, unknown>;
    const defaultPreset = (presets.default && typeof presets.default === "object" ? presets.default : {}) as Record<string, unknown>;
    const [modelProvider, modelId] = defaultModel.split("/");
    if (modelProvider && modelId) {
      defaultPreset.provider = modelProvider;
      defaultPreset.model = modelId;
      presets.default = defaultPreset;
      models.presets = presets;
    }
  }

  data.models = models;

  // Update skills config
  if (enabledSkills && enabledSkills.length > 0) {
    const skills = (data.skills && typeof data.skills === "object" ? data.skills : {}) as Record<string, unknown>;
    skills.enabled = enabledSkills;
    data.skills = skills;
  }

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
