export type AuthProviderTemplate = {
  id: string;
  tokenEndpoint?: string;
  deviceCodeEndpoint?: string;
  scope?: string;
  audience?: string;
  tokenParams?: Record<string, string>;
  tokenHeaders?: Record<string, string>;
  deviceCodeParams?: Record<string, string>;
  deviceCodeHeaders?: Record<string, string>;
  tokenType?: string;
};

export class AuthProviderRegistry {
  private readonly providers = new Map<string, AuthProviderTemplate>();

  register(template: AuthProviderTemplate): void {
    this.providers.set(template.id.toLowerCase(), template);
  }

  get(id: string): AuthProviderTemplate | undefined {
    return this.providers.get(id.toLowerCase());
  }

  list(): AuthProviderTemplate[] {
    return Array.from(this.providers.values());
  }
}

export function createDefaultAuthProviderRegistry(): AuthProviderRegistry {
  const registry = new AuthProviderRegistry();
  registry.register({
    id: "anthropic",
    tokenEndpoint: "https://console.anthropic.com/v1/oauth/token",
    tokenType: "Bearer"
  });
  registry.register({
    id: "google",
    tokenEndpoint: "https://oauth2.googleapis.com/token",
    deviceCodeEndpoint: "https://oauth2.googleapis.com/device/code",
    tokenType: "Bearer"
  });
  registry.register({
    id: "openai-codex",
    tokenEndpoint: "https://auth.openai.com/oauth/token",
    tokenType: "Bearer"
  });
  return registry;
}
