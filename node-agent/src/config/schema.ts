export type ToolPolicyMode = "allow" | "prompt" | "deny";

/** A model preset with main provider/model and optional fallbacks */
export type ModelPreset = {
  /** Display name for the preset */
  name: string;
  /** Primary provider ID (e.g., "anthropic", "google", "openai") */
  provider: string;
  /** Primary model ID within the provider */
  model: string;
  /** Fallback configurations in priority order */
  fallbacks?: Array<{
    provider: string;
    model: string;
  }>;
  /** Optional override for max output tokens */
  maxOutputTokens?: number;
};

export type Config = {
  agentId: string;
  dataDir: string;
  agent: {
    workspaceDir: string;
  };
  gateway: {
    enabled: boolean;
    host: string;
    port: number;
    auth: {
      mode: "none" | "token";
      token: string;
    };
  };
  models: {
    providerMode: "sdk" | "http";
    defaultProvider: string;
    fallbackProviders: string[];
    /** Named model presets (main + fallbacks) */
    presets?: Record<string, ModelPreset>;
    /** Currently active preset name */
    activePreset?: string;
    auth: {
      profilesFile: string;
      cooldownSeconds: number;
      refreshSkewSeconds: number;
      syncExternal: boolean;
      encryption: {
        enabled: boolean;
        keyEnv: string;
        keyFile: string;
        keyCommand: string;
        keychain: {
          service: string;
          account: string;
        };
      };
      providers: Record<
        string,
        {
          tokenEndpoint?: string;
          deviceCodeEndpoint?: string;
          scope?: string;
          audience?: string;
          tokenParams?: Record<string, string>;
          tokenHeaders?: Record<string, string>;
          deviceCodeParams?: Record<string, string>;
          deviceCodeHeaders?: Record<string, string>;
          tokenType?: string;
        }
      >;
    };
    providers: {
      openai?: {
        apiKey?: string;
        apiKeys?: string[];
        authProfiles?: string[];
        authMode?: "bearer";
        baseUrl: string;
        model: string;
        maxOutputTokens: number;
      };
      anthropic?: {
        apiKey?: string;
        apiKeys?: string[];
        authProfiles?: string[];
        authMode?: "api-key" | "bearer";
        baseUrl: string;
        model: string;
        maxOutputTokens: number;
      };
      google?: {
        apiKey?: string;
        apiKeys?: string[];
        authProfiles?: string[];
        authMode?: "x-goog-api-key" | "query" | "bearer";
        baseUrl: string;
        model: string;
        maxOutputTokens: number;
      };
      openrouter?: {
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
    };
  };
  tools: {
    policyMode: ToolPolicyMode;
    allowTools: string[];
    denyTools: string[];
  };
  sessions: {
    dir: string;
    /** Use single shared session for all inputs (WhatsApp, UI, etc.) */
    sharedSession: boolean;
    /** Compaction settings */
    compaction: {
      /** Enable automatic compaction */
      enabled: boolean;
      /** Max estimated tokens before triggering compaction */
      maxTokens: number;
      /** Number of recent messages to keep after compaction */
      keepLastMessages: number;
      /** Use LLM to summarize dropped messages */
      useSummarization: boolean;
    };
  };
  memory: {
    dir: string;
    indexFile: string;
  };
  skills: {
    loadDirs: string[];
    enabled: string[];
    disabled: string[];
  };
  cron: {
    enabled: boolean;
    jobsFile: string;
  };
  integrations: {
    whatsapp: {
      enabled: boolean;
      authDir: string;
      sessionsFile: string;
      selfOnly: boolean;
    };
  };
  approvals: {
    file: string;
  };
  audit: {
    file: string;
  };
  sandbox: {
    allowedRoots: string[];
    allowExec: boolean;
  };
};
