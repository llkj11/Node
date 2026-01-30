import type { Config } from "./schema.js";

export const DEFAULT_CONFIG: Config = {
  agentId: "main",
  dataDir: "~/.node-agent",
  agent: {
    workspaceDir: "~/node-agent-workspace"
  },
  gateway: {
    enabled: true,
    host: "127.0.0.1",
    port: 18789,
    auth: {
      mode: "none",
      token: ""
    }
  },
  models: {
    providerMode: "sdk",
    defaultProvider: "anthropic",
    fallbackProviders: ["openai", "google"],
    presets: {
      default: {
        name: "Default",
        provider: "anthropic",
        model: "claude-sonnet-4-20250514",
        fallbacks: [
          { provider: "google", model: "gemini-2.5-pro" },
          { provider: "openai", model: "gpt-4.1" }
        ]
      },
      alt1: {
        name: "Alt1",
        provider: "google",
        model: "gemini-2.5-pro",
        fallbacks: [
          { provider: "anthropic", model: "claude-sonnet-4-20250514" },
          { provider: "openai", model: "gpt-4.1" }
        ]
      },
      alt2: {
        name: "Alt2",
        provider: "openai",
        model: "gpt-4.1",
        fallbacks: [
          { provider: "anthropic", model: "claude-sonnet-4-20250514" },
          { provider: "google", model: "gemini-2.5-flash" }
        ]
      }
    },
    activePreset: "default",
    auth: {
      profilesFile: "",
      cooldownSeconds: 15,
      refreshSkewSeconds: 60,
      syncExternal: true,
      encryption: {
        enabled: false,
        keyEnv: "NODE_AGENT_AUTH_KEY",
        keyFile: "",
        keyCommand: "",
        keychain: {
          service: "",
          account: ""
        }
      },
      providers: {}
    },
    providers: {
      openai: {
        apiKey: "${OPENAI_API_KEY}",
        apiKeys: [],
        authProfiles: [],
        authMode: "bearer",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-4.1",
        maxOutputTokens: 1200
      },
      anthropic: {
        apiKey: "${ANTHROPIC_API_KEY}",
        apiKeys: [],
        authProfiles: [],
        authMode: "api-key",
        baseUrl: "https://api.anthropic.com/v1",
        model: "claude-3-5-sonnet-latest",
        maxOutputTokens: 1200
      },
      google: {
        apiKey: "${GEMINI_API_KEY}",
        apiKeys: [],
        authProfiles: [],
        authMode: "x-goog-api-key",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        model: "gemini-1.5-pro",
        maxOutputTokens: 1200
      },
      openrouter: {
        apiKey: "${OPENROUTER_API_KEY}",
        apiKeys: [],
        authProfiles: [],
        authMode: "bearer",
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/gpt-4o",
        maxOutputTokens: 1200,
        appUrl: "",
        appName: ""
      }
    }
  },
  tools: {
    policyMode: "prompt",
    allowTools: [],
    denyTools: []
  },
  sessions: {
    dir: "",
    sharedSession: true,
    compaction: {
      enabled: true,
      maxTokens: 100000,
      keepLastMessages: 30,
      useSummarization: true
    }
  },
  memory: {
    dir: "",
    indexFile: ""
  },
  skills: {
    loadDirs: ["~/.node-agent/skills", "./skills"],
    enabled: [],
    disabled: []
  },
  cron: {
    enabled: true,
    jobsFile: ""
  },
  integrations: {
    whatsapp: {
      enabled: true,
      authDir: "",
      sessionsFile: "",
      selfOnly: true
    }
  },
  approvals: {
    file: ""
  },
  audit: {
    file: ""
  },
  sandbox: {
    allowedRoots: ["."],
    allowExec: false
  }
};
