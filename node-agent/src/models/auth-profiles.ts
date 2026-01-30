import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execSync } from "node:child_process";
import type { Config } from "../config/schema.js";
import type { ProviderErrorReason } from "./provider-errors.js";
import { substituteEnvVars } from "../utils/config.js";
import {
  loadClaudeCliCredentials,
  loadCodexCliCredentials,
  loadGcloudAccessToken,
  writeClaudeCliCredentials,
  writeCodexCliCredentials
} from "./auth-cli.js";
import type { AuthProviderRegistry, AuthProviderTemplate } from "./auth-provider-registry.js";

export type AuthProfile = {
  id: string;
  provider: string;
  type?: "api-key" | "oauth" | "token" | "token-refresh" | "aws-sdk";
  preset?: string;
  apiKey?: string;
  apiKeyEnv?: string;
  accessToken?: string;
  accessTokenEnv?: string;
  refreshToken?: string;
  refreshTokenEnv?: string;
  tokenEndpoint?: string;
  deviceCodeEndpoint?: string;
  clientId?: string;
  clientSecret?: string;
  scope?: string;
  audience?: string;
  expiresAt?: number;
  tokenParams?: Record<string, string>;
  tokenHeaders?: Record<string, string>;
  deviceCodeParams?: Record<string, string>;
  deviceCodeHeaders?: Record<string, string>;
  tokenType?: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  label?: string;
  deviceCode?: string;
  userCode?: string;
  verificationUri?: string;
  verificationUriComplete?: string;
  deviceCodeExpiresAt?: number;
  deviceCodeInterval?: number;
  awsAccessKeyId?: string;
  awsAccessKeyIdEnv?: string;
  awsSecretAccessKey?: string;
  awsSecretAccessKeyEnv?: string;
  awsSessionToken?: string;
  awsSessionTokenEnv?: string;
  awsRegion?: string;
  awsProfile?: string;
};

export type ResolvedAuthProfile = {
  id: string;
  provider: string;
  type: "api-key" | "oauth" | "token" | "token-refresh" | "aws-sdk";
  apiKey?: string;
  accessToken?: string;
  expiresAt?: number;
  tokenType?: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  awsAccessKeyId?: string;
  awsSecretAccessKey?: string;
  awsSessionToken?: string;
  awsRegion?: string;
  awsProfile?: string;
  label?: string;
  source: "config" | "file";
};

export type ProviderAuthConfig = {
  apiKey?: string;
  apiKeys?: string[];
  authProfiles?: string[];
};

type ProfilesFileFormat = "array" | "object";

type ProfilesFileData = {
  format: ProfilesFileFormat;
  profiles: AuthProfile[];
  extra?: Record<string, unknown>;
  encrypted?: boolean;
};

export class AuthProfileManager {
  private readonly cooldownMs: number;
  private readonly refreshSkewMs: number;
  private readonly profilesFile: string;
  private readonly encryptionEnabled: boolean;
  private readonly encryptionSecret: string | null;
  private useEncryption: boolean;
  private readonly authProviders?: AuthProviderRegistry;
  private readonly syncExternal: boolean;
  private readonly externalSyncCooldownMs: number;
  private lastExternalSync: number;
  private fileProfilesByProvider: Map<string, AuthProfile[]>;
  private fileProfilesById: Map<string, AuthProfile>;
  private fileFormat: ProfilesFileFormat;
  private fileExtra: Record<string, unknown>;
  private fileEncrypted: boolean;
  private readonly lastUsed = new Map<string, number>();
  private readonly cooldownUntil = new Map<string, number>();

  constructor(config: Config, authProviders?: AuthProviderRegistry) {
    this.cooldownMs = Math.max(1000, (config.models.auth?.cooldownSeconds ?? 15) * 1000);
    this.refreshSkewMs = Math.max(0, (config.models.auth?.refreshSkewSeconds ?? 60) * 1000);
    this.profilesFile = config.models.auth?.profilesFile ?? "";
    this.encryptionEnabled = Boolean(config.models.auth?.encryption?.enabled);
    this.encryptionSecret = resolveEncryptionSecret(config.models.auth?.encryption);
    this.useEncryption = this.encryptionEnabled;
    this.authProviders = authProviders;
    this.syncExternal = config.models.auth?.syncExternal ?? true;
    this.externalSyncCooldownMs = 30000;
    this.lastExternalSync = 0;
    const fileData = loadAuthProfilesFile(this.profilesFile, this.encryptionSecret);
    this.fileFormat = fileData.format;
    this.fileExtra = fileData.extra ?? {};
    this.fileEncrypted = fileData.encrypted ?? false;
    if (this.fileEncrypted && this.encryptionSecret) {
      this.useEncryption = true;
    }
    this.fileProfilesByProvider = indexProfilesByProvider(fileData.profiles);
    this.fileProfilesById = indexProfilesById(fileData.profiles);
  }

  hasProfiles(provider: string, providerConfig: ProviderAuthConfig): boolean {
    if (providerConfig.apiKey && substituteEnvVars(providerConfig.apiKey).trim()) return true;
    if (providerConfig.apiKeys && providerConfig.apiKeys.some((key) => substituteEnvVars(key || "").trim())) {
      return true;
    }
    // Sync external credentials first (synchronously check if we can sync)
    if (this.syncExternal && Date.now() - this.lastExternalSync >= this.externalSyncCooldownMs) {
      this.syncExternalCredentials();
      this.lastExternalSync = Date.now();
    }
    const normalizedProvider = provider.toLowerCase();
    const fileProfiles = this.fileProfilesByProvider.get(normalizedProvider) ?? [];
    return fileProfiles.length > 0;
  }

  async getOrderedProfiles(
    provider: string,
    providerConfig: ProviderAuthConfig
  ): Promise<ResolvedAuthProfile[]> {
    await this.maybeSyncExternal();
    const normalizedProvider = provider.toLowerCase();
    const inline = buildInlineProfiles(normalizedProvider, providerConfig);
    const fileProfiles = await this.resolveFileProfiles(this.fileProfilesByProvider.get(normalizedProvider) ?? []);
    let merged = dedupeProfiles([...inline, ...fileProfiles]);

    if (providerConfig.authProfiles && providerConfig.authProfiles.length > 0) {
      const locked = pickById(merged, providerConfig.authProfiles);
      if (locked.length > 0) {
        merged = locked;
      } else {
        merged = reorderById(merged, providerConfig.authProfiles);
      }
    }

    if (merged.length === 0) return [];

    const withOrder = merged.map((profile, index) => ({ ...profile, __order: index }));
    const available = withOrder.filter((profile) => !this.isInCooldown(profile.id));
    const candidates = available.length > 0 ? available : withOrder;
    const sorted = [...candidates].sort((a, b) => {
      const lastA = this.lastUsed.get(a.id) ?? 0;
      const lastB = this.lastUsed.get(b.id) ?? 0;
      if (lastA !== lastB) return lastB - lastA;
      return a.__order - b.__order;
    });

    return sorted.map(({ __order, ...rest }) => rest);
  }

  markUsed(profileId: string): void {
    this.lastUsed.set(profileId, Date.now());
  }

  markFailure(profileId: string, reason: ProviderErrorReason): void {
    if (!shouldCooldown(reason)) return;
    this.cooldownUntil.set(profileId, Date.now() + this.cooldownMs);
  }

  isInCooldown(profileId: string): boolean {
    const until = this.cooldownUntil.get(profileId);
    if (!until) return false;
    if (Date.now() >= until) {
      this.cooldownUntil.delete(profileId);
      return false;
    }
    return true;
  }

  listProfiles(): Array<{
    id: string;
    provider: string;
    type: string;
    label?: string;
    expiresAt?: number;
  }> {
    return Array.from(this.fileProfilesById.values()).map((profile) => ({
      id: profile.id,
      provider: profile.provider,
      type: profile.type ?? "api-key",
      label: profile.label,
      expiresAt: profile.expiresAt
    }));
  }

  async syncExternalCredentials(): Promise<{ updated: string[]; skipped: string[] }> {
    const updated: string[] = [];
    const skipped: string[] = [];
    if (!this.syncExternal) return { updated, skipped: ["disabled"] };
    if (this.fileEncrypted && !this.encryptionSecret) return { updated, skipped: ["encrypted_locked"] };

    const claude = loadClaudeCliCredentials();
    if (claude?.accessToken) {
      const ok = this.upsertProfile({
        id: "anthropic:claude-cli",
        provider: "anthropic",
        type: claude.refreshToken ? "token-refresh" : "token",
        accessToken: claude.accessToken,
        refreshToken: claude.refreshToken,
        expiresAt: claude.expiresAt,
        tokenType: claude.tokenType,
        preset: "anthropic"
      });
      if (ok) updated.push("anthropic:claude-cli");
    }

    const codex = loadCodexCliCredentials();
    if (codex?.accessToken) {
      const ok = this.upsertProfile({
        id: "openai:codex-cli",
        provider: "openai",
        type: codex.refreshToken ? "token-refresh" : "token",
        accessToken: codex.accessToken,
        refreshToken: codex.refreshToken,
        expiresAt: codex.expiresAt,
        tokenType: codex.tokenType,
        preset: "openai-codex"
      });
      if (ok) updated.push("openai:codex-cli");
    }

    const gcloud = loadGcloudAccessToken();
    if (gcloud?.accessToken) {
      const ok = this.upsertProfile({
        id: "google:gcloud",
        provider: "google",
        type: "token",
        accessToken: gcloud.accessToken,
        tokenType: gcloud.tokenType,
        preset: "google"
      });
      if (ok) updated.push("google:gcloud");
    }

    if (updated.length === 0) {
      skipped.push("none_found");
    }

    return { updated, skipped };
  }

  upsertProfile(profile: AuthProfile): boolean {
    if (!profile.id || !profile.provider) return false;
    const existing = this.fileProfilesById.get(profile.id);
    if (existing) {
      Object.assign(existing, profile);
    } else {
      const normalized = normalizeProfile(profile);
      this.fileProfilesById.set(normalized.id, normalized);
      const list = this.fileProfilesByProvider.get(normalized.provider) ?? [];
      list.push(normalized);
      this.fileProfilesByProvider.set(normalized.provider, list);
    }
    this.persistProfiles();
    return true;
  }

  async forceRefresh(profileId: string): Promise<boolean> {
    const profile = this.fileProfilesById.get(profileId);
    if (!profile) return false;
    const template = this.resolveTemplate(profile);
    const refreshed = await refreshAccessToken(applyTemplate(profile, template));
    if (!refreshed) return false;
    this.applyRefresh(profileId, refreshed);
    return true;
  }

  async startDeviceFlow(profileId: string): Promise<{
    userCode: string;
    verificationUri: string;
    verificationUriComplete?: string;
    expiresAt?: number;
    intervalSeconds?: number;
  } | null> {
    const profile = this.fileProfilesById.get(profileId);
    if (!profile) return null;
    const template = this.resolveTemplate(profile);
    const effective = applyTemplate(profile, template);
    const deviceCodeEndpoint = resolveEnvString(effective.deviceCodeEndpoint);
    const clientId = resolveEnvString(effective.clientId);
    if (!deviceCodeEndpoint || !clientId) return null;

    const params = new URLSearchParams();
    params.set("client_id", clientId);
    if (effective.scope) params.set("scope", effective.scope);
    if (effective.audience) params.set("audience", effective.audience);
    if (effective.deviceCodeParams) {
      for (const [key, value] of Object.entries(effective.deviceCodeParams)) {
        if (typeof value === "string" && value.trim()) params.set(key, substituteEnvVars(value).trim());
      }
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/x-www-form-urlencoded"
    };
    if (effective.deviceCodeHeaders) {
      for (const [key, value] of Object.entries(effective.deviceCodeHeaders)) {
        if (typeof value === "string" && value.trim()) headers[key] = substituteEnvVars(value).trim();
      }
    }

    try {
      const res = await fetch(deviceCodeEndpoint, {
        method: "POST",
        headers,
        body: params.toString()
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Record<string, unknown>;
      const deviceCode = typeof data.device_code === "string" ? data.device_code : "";
      const userCode = typeof data.user_code === "string" ? data.user_code : "";
      const verificationUri = typeof data.verification_uri === "string" ? data.verification_uri : "";
      const verificationUriComplete =
        typeof data.verification_uri_complete === "string" ? data.verification_uri_complete : undefined;
      const expiresIn = typeof data.expires_in === "number" ? data.expires_in : undefined;
      const interval = typeof data.interval === "number" ? data.interval : undefined;
      if (!deviceCode || !userCode || !verificationUri) return null;

      profile.deviceCode = deviceCode;
      profile.userCode = userCode;
      profile.verificationUri = verificationUri;
      profile.verificationUriComplete = verificationUriComplete;
      profile.deviceCodeExpiresAt = expiresIn ? Date.now() + expiresIn * 1000 : undefined;
      profile.deviceCodeInterval = interval;
      this.persistProfiles();

      return {
        userCode,
        verificationUri,
        verificationUriComplete,
        expiresAt: profile.deviceCodeExpiresAt,
        intervalSeconds: interval
      };
    } catch {
      return null;
    }
  }

  async pollDeviceFlow(profileId: string): Promise<{ status: string; message?: string }> {
    const profile = this.fileProfilesById.get(profileId);
    if (!profile) return { status: "missing_profile" };
    const template = this.resolveTemplate(profile);
    const effective = applyTemplate(profile, template);
    const tokenEndpoint = resolveEnvString(effective.tokenEndpoint);
    const clientId = resolveEnvString(effective.clientId);
    const deviceCode = profile.deviceCode ?? "";
    if (!tokenEndpoint || !clientId || !deviceCode) return { status: "missing_fields" };

    const params = new URLSearchParams();
    params.set("grant_type", "urn:ietf:params:oauth:grant-type:device_code");
    params.set("device_code", deviceCode);
    params.set("client_id", clientId);
    const clientSecret = resolveEnvString(effective.clientSecret);
    if (clientSecret) params.set("client_secret", clientSecret);

    const headers: Record<string, string> = {
      "Content-Type": "application/x-www-form-urlencoded"
    };
    if (effective.tokenHeaders) {
      for (const [key, value] of Object.entries(effective.tokenHeaders)) {
        if (typeof value === "string" && value.trim()) headers[key] = substituteEnvVars(value).trim();
      }
    }

    try {
      const res = await fetch(tokenEndpoint, {
        method: "POST",
        headers,
        body: params.toString()
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const error = typeof data.error === "string" ? data.error : "unknown_error";
        if (error === "authorization_pending") return { status: "pending" };
        if (error === "slow_down") return { status: "slow_down" };
        if (error === "expired_token") {
          profile.deviceCode = undefined;
          profile.userCode = undefined;
          profile.verificationUri = undefined;
          profile.verificationUriComplete = undefined;
          profile.deviceCodeExpiresAt = undefined;
          profile.deviceCodeInterval = undefined;
          this.persistProfiles();
          return { status: "expired" };
        }
        return { status: "error", message: error };
      }

      const accessToken = typeof data.access_token === "string" ? data.access_token : "";
      if (!accessToken) return { status: "error", message: "missing_access_token" };
      const refreshToken = typeof data.refresh_token === "string" ? data.refresh_token : undefined;
      const tokenType = typeof data.token_type === "string" ? data.token_type : undefined;
      const expiresIn = typeof data.expires_in === "number" ? data.expires_in : undefined;
      const expiresAt = expiresIn ? Date.now() + expiresIn * 1000 : undefined;

      profile.accessToken = accessToken;
      profile.refreshToken = refreshToken ?? profile.refreshToken;
      profile.tokenType = tokenType ?? profile.tokenType;
      profile.expiresAt = expiresAt ?? profile.expiresAt;
      profile.deviceCode = undefined;
      profile.userCode = undefined;
      profile.verificationUri = undefined;
      profile.verificationUriComplete = undefined;
      profile.deviceCodeExpiresAt = undefined;
      profile.deviceCodeInterval = undefined;
      this.persistProfiles();

      return { status: "success" };
    } catch {
      return { status: "error", message: "request_failed" };
    }
  }

  private async resolveFileProfiles(profiles: AuthProfile[]): Promise<ResolvedAuthProfile[]> {
    const resolved: ResolvedAuthProfile[] = [];
    for (const profile of profiles) {
      const resolvedProfile = await this.resolveProfile(profile);
      if (!resolvedProfile) continue;
      resolved.push({
        id: profile.id,
        provider: profile.provider.toLowerCase(),
        type: resolvedProfile.type,
        apiKey: resolvedProfile.apiKey,
        accessToken: resolvedProfile.accessToken,
        expiresAt: resolvedProfile.expiresAt,
        tokenType: resolvedProfile.tokenType,
        headers: resolvedProfile.headers,
        query: resolvedProfile.query,
        awsAccessKeyId: resolvedProfile.awsAccessKeyId,
        awsSecretAccessKey: resolvedProfile.awsSecretAccessKey,
        awsSessionToken: resolvedProfile.awsSessionToken,
        awsRegion: resolvedProfile.awsRegion,
        awsProfile: resolvedProfile.awsProfile,
        label: profile.label,
        source: "file"
      });
    }
    return resolved;
  }

  private async resolveProfile(profile: AuthProfile): Promise<{
    type: "api-key" | "oauth" | "token" | "token-refresh" | "aws-sdk";
    apiKey?: string;
    accessToken?: string;
    expiresAt?: number;
    tokenType?: string;
    headers?: Record<string, string>;
    query?: Record<string, string>;
    awsAccessKeyId?: string;
    awsSecretAccessKey?: string;
    awsSessionToken?: string;
    awsRegion?: string;
    awsProfile?: string;
  } | null> {
    const template = this.resolveTemplate(profile);
    const effective = applyTemplate(profile, template);
    const type = effective.type ?? "api-key";
    if (type === "api-key") {
      const apiKey = resolveEnvString(effective.apiKey, effective.apiKeyEnv);
      if (!apiKey) return null;
      return {
        type,
        apiKey,
        headers: resolveStringRecord(effective.headers),
        query: resolveStringRecord(effective.query)
      };
    }

    if (type === "aws-sdk") {
      const awsAccessKeyId = resolveEnvString(effective.awsAccessKeyId, effective.awsAccessKeyIdEnv);
      const awsSecretAccessKey = resolveEnvString(
        effective.awsSecretAccessKey,
        effective.awsSecretAccessKeyEnv
      );
      const awsSessionToken = resolveEnvString(effective.awsSessionToken, effective.awsSessionTokenEnv);
      return {
        type,
        awsAccessKeyId: awsAccessKeyId || undefined,
        awsSecretAccessKey: awsSecretAccessKey || undefined,
        awsSessionToken: awsSessionToken || undefined,
        awsRegion: effective.awsRegion,
        awsProfile: effective.awsProfile,
        headers: resolveStringRecord(effective.headers),
        query: resolveStringRecord(effective.query)
      };
    }

    const accessToken = resolveEnvString(effective.accessToken, effective.accessTokenEnv);
    const expiresAt = effective.expiresAt;
    const shouldRefresh = needsRefresh(accessToken, expiresAt, this.refreshSkewMs);
    if (shouldRefresh) {
      const refreshed = await refreshAccessToken(effective);
      if (refreshed) {
        this.applyRefresh(profile.id, refreshed);
        return {
          type,
          accessToken: refreshed.accessToken,
          tokenType: refreshed.tokenType,
          expiresAt: refreshed.expiresAt,
          headers: resolveStringRecord(effective.headers),
          query: resolveStringRecord(effective.query)
        };
      }
    }

    if (!accessToken) return null;
    return {
      type,
      accessToken,
      tokenType: effective.tokenType,
      expiresAt,
      headers: resolveStringRecord(effective.headers),
      query: resolveStringRecord(effective.query)
    };
  }

  private applyRefresh(profileId: string, refreshed: RefreshResult): void {
    const profile = this.fileProfilesById.get(profileId);
    if (!profile) return;
    profile.accessToken = refreshed.accessToken;
    profile.tokenType = refreshed.tokenType ?? profile.tokenType;
    profile.expiresAt = refreshed.expiresAt;
    if (refreshed.refreshToken) profile.refreshToken = refreshed.refreshToken;
    if (refreshed.scope) profile.scope = refreshed.scope;
    this.persistProfiles();

    if (profileId === "anthropic:claude-cli") {
      writeClaudeCliCredentials({
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken,
        expiresAt: refreshed.expiresAt,
        tokenType: refreshed.tokenType,
        source: "claude-cli"
      });
    }
    if (profileId === "openai:codex-cli") {
      writeCodexCliCredentials({
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken,
        expiresAt: refreshed.expiresAt,
        tokenType: refreshed.tokenType,
        source: "codex-cli"
      });
    }
  }

  private persistProfiles(): void {
    if (!this.profilesFile) return;
    if (this.fileEncrypted && !this.encryptionSecret) return;
    if (this.encryptionEnabled && !this.encryptionSecret) return;
    const profiles = Array.from(this.fileProfilesById.values());
    const payload = buildProfilesPayload(this.fileFormat, profiles, this.fileExtra);
    try {
      const dir = path.dirname(this.profilesFile);
      if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (this.useEncryption) {
        const encrypted = encryptPayload(payload, this.encryptionSecret);
        if (!encrypted) return;
        fs.writeFileSync(this.profilesFile, JSON.stringify(encrypted, null, 2));
      } else {
        fs.writeFileSync(this.profilesFile, JSON.stringify(payload, null, 2));
      }
    } catch {
      // Best-effort persistence.
    }
  }

  private resolveTemplate(profile: AuthProfile) {
    if (!this.authProviders) return undefined;
    const key = profile.preset ?? profile.provider;
    return this.authProviders.get(key);
  }

  private async maybeSyncExternal(): Promise<void> {
    if (!this.syncExternal) return;
    const now = Date.now();
    if (now - this.lastExternalSync < this.externalSyncCooldownMs) return;
    this.lastExternalSync = now;
    await this.syncExternalCredentials();
  }
}

function loadAuthProfilesFile(filePath: string, secret: string | null): ProfilesFileData {
  if (!filePath) return { format: "object", profiles: [], extra: {} };
  if (!fs.existsSync(filePath)) return { format: "object", profiles: [], extra: {} };
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (isEncryptedEnvelope(parsed)) {
      const decrypted = decryptPayload(parsed, secret);
      if (!decrypted) {
        return { format: "object", profiles: [], extra: {}, encrypted: true };
      }
      return parseProfilesPayload(decrypted, true);
    }
    if (Array.isArray(parsed)) {
      return {
        format: "array",
        profiles: parsed.filter(isAuthProfileLike).map(normalizeProfile),
        encrypted: false
      };
    }
    if (parsed && typeof parsed === "object" && Array.isArray((parsed as any).profiles)) {
      const { profiles, ...extra } = parsed as { profiles: unknown[] } & Record<string, unknown>;
      return {
        format: "object",
        profiles: profiles.filter(isAuthProfileLike).map(normalizeProfile),
        extra,
        encrypted: false
      };
    }
  } catch {
    return { format: "object", profiles: [], extra: {} };
  }
  return { format: "object", profiles: [], extra: {} };
}

function indexProfilesByProvider(profiles: AuthProfile[]): Map<string, AuthProfile[]> {
  const map = new Map<string, AuthProfile[]>();
  for (const profile of profiles) {
    const provider = profile.provider.toLowerCase();
    const list = map.get(provider) ?? [];
    list.push(profile);
    map.set(provider, list);
  }
  return map;
}

function indexProfilesById(profiles: AuthProfile[]): Map<string, AuthProfile> {
  const map = new Map<string, AuthProfile>();
  for (const profile of profiles) {
    map.set(profile.id, profile);
  }
  return map;
}

function normalizeProfile(profile: AuthProfile): AuthProfile {
  return {
    ...profile,
    provider: profile.provider.toLowerCase(),
    type: (profile.type ?? "api-key") as AuthProfile["type"]
  };
}

function isAuthProfileLike(value: unknown): value is AuthProfile {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  return typeof rec.id === "string" && typeof rec.provider === "string";
}

function buildInlineProfiles(provider: string, config: ProviderAuthConfig): ResolvedAuthProfile[] {
  const profiles: ResolvedAuthProfile[] = [];
  if (config.apiKey) {
    const apiKey = substituteEnvVars(config.apiKey).trim();
    if (apiKey) {
      profiles.push({
        id: `config:${provider}:primary`,
        provider,
        type: "api-key",
        apiKey,
        source: "config"
      });
    }
  }
  if (config.apiKeys && Array.isArray(config.apiKeys)) {
    config.apiKeys.forEach((key, index) => {
      if (!key) return;
      const apiKey = substituteEnvVars(key).trim();
      if (!apiKey) return;
      profiles.push({
        id: `config:${provider}:${index + 1}`,
        provider,
        type: "api-key",
        apiKey,
        source: "config"
      });
    });
  }
  return profiles;
}

function resolveEnvString(value?: string, envKey?: string): string {
  if (value) return substituteEnvVars(value).trim();
  if (envKey) return (process.env[envKey] ?? "").trim();
  return "";
}

function resolveStringRecord(input?: Record<string, string>): Record<string, string> | undefined {
  if (!input) return undefined;
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== "string") continue;
    output[key] = substituteEnvVars(value).trim();
  }
  return output;
}

function dedupeProfiles(profiles: ResolvedAuthProfile[]): ResolvedAuthProfile[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const deduped: ResolvedAuthProfile[] = [];
  for (const profile of profiles) {
    if (seenIds.has(profile.id)) continue;
    const keyFingerprint = `${profile.provider}:${profile.apiKey ?? ""}:${profile.accessToken ?? ""}`;
    if (seenKeys.has(keyFingerprint)) continue;
    seenIds.add(profile.id);
    seenKeys.add(keyFingerprint);
    deduped.push(profile);
  }
  return deduped;
}

function reorderById(profiles: ResolvedAuthProfile[], order: string[]): ResolvedAuthProfile[] {
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  const reordered: ResolvedAuthProfile[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const profile = byId.get(id);
    if (!profile) continue;
    reordered.push(profile);
    seen.add(id);
  }
  for (const profile of profiles) {
    if (seen.has(profile.id)) continue;
    reordered.push(profile);
  }
  return reordered;
}

function pickById(profiles: ResolvedAuthProfile[], order: string[]): ResolvedAuthProfile[] {
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  const picked: ResolvedAuthProfile[] = [];
  for (const id of order) {
    const profile = byId.get(id);
    if (profile) picked.push(profile);
  }
  return picked;
}

function shouldCooldown(reason: ProviderErrorReason): boolean {
  return reason === "auth" || reason === "rate_limit" || reason === "overloaded";
}

type RefreshResult = {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  expiresAt?: number;
  scope?: string;
};

function needsRefresh(accessToken: string | undefined, expiresAt: number | undefined, skewMs: number): boolean {
  if (!expiresAt) return !accessToken;
  return Date.now() >= expiresAt - skewMs;
}

async function refreshAccessToken(profile: AuthProfile): Promise<RefreshResult | null> {
  const tokenEndpoint = resolveEnvString(profile.tokenEndpoint);
  if (!tokenEndpoint) return null;
  const refreshToken = resolveEnvString(profile.refreshToken, profile.refreshTokenEnv);
  if (!refreshToken) return null;

  const params = new URLSearchParams();
  params.set("grant_type", "refresh_token");
  params.set("refresh_token", refreshToken);

  const clientId = resolveEnvString(profile.clientId);
  const clientSecret = resolveEnvString(profile.clientSecret);
  if (clientId) params.set("client_id", clientId);
  if (clientSecret) params.set("client_secret", clientSecret);
  if (profile.scope) params.set("scope", profile.scope);
  if (profile.audience) params.set("audience", profile.audience);

  if (profile.tokenParams) {
    for (const [key, value] of Object.entries(profile.tokenParams)) {
      if (typeof value === "string" && value.trim()) params.set(key, substituteEnvVars(value).trim());
    }
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded"
  };
  if (profile.tokenHeaders) {
    for (const [key, value] of Object.entries(profile.tokenHeaders)) {
      if (typeof value === "string" && value.trim()) headers[key] = substituteEnvVars(value).trim();
    }
  }

  try {
    const res = await fetch(tokenEndpoint, {
      method: "POST",
      headers,
      body: params.toString()
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    const accessToken = typeof data.access_token === "string" ? data.access_token : "";
    if (!accessToken) return null;
    const tokenType = typeof data.token_type === "string" ? data.token_type : undefined;
    const refresh = typeof data.refresh_token === "string" ? data.refresh_token : undefined;
    const expiresIn = typeof data.expires_in === "number" ? data.expires_in : undefined;
    const expiresAt = expiresIn ? Date.now() + expiresIn * 1000 : undefined;
    const scope = typeof data.scope === "string" ? data.scope : undefined;
    return { accessToken, refreshToken: refresh, tokenType, expiresAt, scope };
  } catch {
    return null;
  }
}

function applyTemplate(profile: AuthProfile, template?: AuthProviderTemplate): AuthProfile {
  if (!template) return profile;
  return {
    ...template,
    ...profile,
    tokenParams: mergeRecord(template.tokenParams, profile.tokenParams),
    tokenHeaders: mergeRecord(template.tokenHeaders, profile.tokenHeaders),
    deviceCodeParams: mergeRecord(template.deviceCodeParams, profile.deviceCodeParams),
    deviceCodeHeaders: mergeRecord(template.deviceCodeHeaders, profile.deviceCodeHeaders)
  };
}

function mergeRecord(
  base?: Record<string, string>,
  override?: Record<string, string>
): Record<string, string> | undefined {
  if (!base && !override) return undefined;
  return {
    ...(base ?? {}),
    ...(override ?? {})
  };
}

type EncryptionEnvelope = {
  encrypted: true;
  version: number;
  algorithm: "aes-256-gcm";
  salt: string;
  iv: string;
  tag: string;
  data: string;
};

function isEncryptedEnvelope(value: unknown): value is EncryptionEnvelope {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  return rec.encrypted === true && typeof rec.data === "string";
}

function encryptPayload(payload: unknown, secret: string | null): EncryptionEnvelope | null {
  if (!secret) return null;
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(secret, salt, 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted: true,
    version: 1,
    algorithm: "aes-256-gcm",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: ciphertext.toString("base64")
  };
}

function decryptPayload(envelope: EncryptionEnvelope, secret: string | null): unknown | null {
  if (!secret) return null;
  try {
    const salt = Buffer.from(envelope.salt, "base64");
    const iv = Buffer.from(envelope.iv, "base64");
    const tag = Buffer.from(envelope.tag, "base64");
    const data = Buffer.from(envelope.data, "base64");
    const key = crypto.scryptSync(secret, salt, 32);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(data), decipher.final()]);
    return JSON.parse(plaintext.toString("utf8"));
  } catch {
    return null;
  }
}

function buildProfilesPayload(
  format: ProfilesFileFormat,
  profiles: AuthProfile[],
  extra: Record<string, unknown>
): unknown {
  if (format === "array") return profiles;
  return { ...extra, profiles };
}

function parseProfilesPayload(payload: unknown, encrypted: boolean): ProfilesFileData {
  if (Array.isArray(payload)) {
    return {
      format: "array",
      profiles: payload.filter(isAuthProfileLike).map(normalizeProfile),
      encrypted
    };
  }
  if (payload && typeof payload === "object" && Array.isArray((payload as any).profiles)) {
    const { profiles, ...extra } = payload as { profiles: unknown[] } & Record<string, unknown>;
    return {
      format: "object",
      profiles: profiles.filter(isAuthProfileLike).map(normalizeProfile),
      extra,
      encrypted
    };
  }
  return { format: "object", profiles: [], extra: {}, encrypted };
}

type EncryptionConfig = {
  enabled?: boolean;
  keyEnv?: string;
  keyFile?: string;
  keyCommand?: string;
  keychain?: { service?: string; account?: string };
};

function resolveEncryptionSecret(config?: EncryptionConfig): string | null {
  if (!config) return null;
  if (config.keyCommand) {
    try {
      const output = execSync(config.keyCommand, { stdio: ["ignore", "pipe", "ignore"] })
        .toString("utf8")
        .trim();
      if (output) return output;
    } catch {
      // ignore
    }
  }
  if (config.keyEnv) {
    const envValue = process.env[config.keyEnv];
    if (envValue && envValue.trim()) return envValue.trim();
  }
  if (config.keyFile) {
    try {
      const content = fs.readFileSync(config.keyFile, "utf8").trim();
      if (content) return content;
    } catch {
      // ignore
    }
  }
  if (config.keychain?.service && config.keychain?.account) {
    const keychainValue = resolveKeychainSecret(config.keychain.service, config.keychain.account);
    if (keychainValue) return keychainValue;
  }
  return null;
}

function resolveKeychainSecret(service: string, account: string): string | null {
  try {
    const platform = process.platform;
    if (platform === "darwin") {
      const cmd = `security find-generic-password -s "${service}" -a "${account}" -w`;
      const output = execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] }).toString("utf8").trim();
      return output || null;
    }
    if (platform === "linux") {
      const cmd = `secret-tool lookup service "${service}" account "${account}"`;
      const output = execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] }).toString("utf8").trim();
      return output || null;
    }
  } catch {
    return null;
  }
  return null;
}
