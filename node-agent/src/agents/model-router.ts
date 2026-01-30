import type { Config } from "../config/schema.js";
import type { ProviderRegistry } from "../models/providers.js";
import type { ModelProvider } from "../models/types.js";

export type ModelDecision = {
  provider: ModelProvider;
  reason: string;
};

export function selectProvider(config: Config, registry: ProviderRegistry): ModelDecision {
  const desired = config.models.defaultProvider;
  const provider = registry.get(desired);
  if (provider) {
    return { provider, reason: `default:${desired}` };
  }

  for (const fallback of config.models.fallbackProviders) {
    const candidate = registry.get(fallback);
    if (candidate) {
      return { provider: candidate, reason: `fallback:${fallback}` };
    }
  }

  const available = registry.list();
  if (available.length === 0) {
    throw new Error("no providers registered");
  }
  return { provider: available[0], reason: `fallback:${available[0].name}` };
}
