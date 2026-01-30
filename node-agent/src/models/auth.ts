export type AuthProfile = {
  id: string;
  provider: string;
  apiKeyEnv: string;
};

export function resolveAuthProfile(profileId: string): AuthProfile {
  return {
    id: profileId,
    provider: "anthropic",
    apiKeyEnv: "ANTHROPIC_API_KEY"
  };
}
