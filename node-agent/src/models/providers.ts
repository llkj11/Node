import type { ModelProvider } from "./types.js";
import type { Config } from "../config/schema.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { ToolPolicy } from "../tools/policy.js";
import { createMockProvider } from "./providers/mock.js";
import { createOpenAIProvider } from "./providers/openai.js";
import { createAnthropicProvider } from "./providers/anthropic.js";
import { createPiSdkProvider } from "./providers/pi-sdk.js";
import { createGoogleProvider } from "./providers/google.js";
import { createOpenRouterProvider } from "./providers/openrouter.js";
import { AuthProfileManager } from "./auth-profiles.js";

export type ProviderRegistry = {
  register: (provider: ModelProvider) => void;
  get: (name: string) => ModelProvider | undefined;
  list: () => ModelProvider[];
};

export function createProviderRegistry(): ProviderRegistry {
  const providers = new Map<string, ModelProvider>();
  return {
    register(provider) {
      providers.set(provider.name, provider);
    },
    get(name) {
      return providers.get(name);
    },
    list() {
      return Array.from(providers.values());
    }
  };
}

export function createProviderRegistryFromConfig(
  config: Config,
  toolRegistry: ToolRegistry,
  toolPolicy: ToolPolicy,
  authManager?: AuthProfileManager
): ProviderRegistry {
  const registry = createProviderRegistry();
  const manager = authManager ?? new AuthProfileManager(config);

  if (config.models.providerMode === "sdk") {
    const anthropicSdk = createPiSdkProvider({
      config,
      providerId: "anthropic",
      toolRegistry,
      toolPolicy
    });
    const openaiSdk = createPiSdkProvider({
      config,
      providerId: "openai",
      toolRegistry,
      toolPolicy
    });
    if (anthropicSdk) registry.register(anthropicSdk);
    if (openaiSdk) registry.register(openaiSdk);
  }

  if (config.models.providerMode === "http" || registry.list().length === 0) {
    const openai = createOpenAIProvider(config, manager);
    const anthropic = createAnthropicProvider(config, manager);
    const google = createGoogleProvider(config, manager);
    const openrouter = createOpenRouterProvider(config, manager);
    if (openai) registry.register(openai);
    if (anthropic) registry.register(anthropic);
    if (google) registry.register(google);
    if (openrouter) registry.register(openrouter);
  }

  registry.register(createMockProvider());
  return registry;
}
