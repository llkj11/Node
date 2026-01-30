import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";

export type ExternalAuthCredentials = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenType?: string;
  source: "claude-cli" | "codex-cli" | "gcloud";
};

export function loadClaudeCliCredentials(): ExternalAuthCredentials | null {
  const fromKeychain = loadClaudeKeychainCredentials();
  if (fromKeychain) return fromKeychain;
  const filePath = path.join(os.homedir(), ".claude", ".credentials.json");
  const fromFile = loadTokenFile(filePath, "claude-cli");
  if (!fromFile) return null;
  return fromFile;
}

export function loadCodexCliCredentials(): ExternalAuthCredentials | null {
  const filePath = path.join(os.homedir(), ".codex", "auth.json");
  return loadTokenFile(filePath, "codex-cli");
}

export function loadGcloudAccessToken(): ExternalAuthCredentials | null {
  const token =
    tryCommand("gcloud auth print-access-token") ??
    tryCommand("gcloud auth application-default print-access-token");
  if (!token) return null;
  return {
    accessToken: token,
    tokenType: "Bearer",
    source: "gcloud"
  };
}

export function writeClaudeCliCredentials(credentials: ExternalAuthCredentials): void {
  const payload = {
    access_token: credentials.accessToken,
    refresh_token: credentials.refreshToken,
    token_type: credentials.tokenType,
    expires_at: credentials.expiresAt
  };
  const serialized = JSON.stringify(payload, null, 2);
  const keychainUpdated = writeClaudeKeychainCredentials(serialized);
  if (keychainUpdated) return;
  const filePath = path.join(os.homedir(), ".claude", ".credentials.json");
  ensureDir(path.dirname(filePath));
  try {
    fs.writeFileSync(filePath, serialized);
  } catch {
    // Best effort.
  }
}

export function writeCodexCliCredentials(credentials: ExternalAuthCredentials): void {
  const payload = {
    access_token: credentials.accessToken,
    refresh_token: credentials.refreshToken,
    token_type: credentials.tokenType,
    expires_at: credentials.expiresAt
  };
  const filePath = path.join(os.homedir(), ".codex", "auth.json");
  ensureDir(path.dirname(filePath));
  try {
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2));
  } catch {
    // Best effort.
  }
}

function loadClaudeKeychainCredentials(): ExternalAuthCredentials | null {
  if (process.platform !== "darwin") return null;
  try {
    const output = execSync(
      `security find-generic-password -s "Claude Code-credentials" -w`,
      { stdio: ["ignore", "pipe", "ignore"] }
    )
      .toString("utf8")
      .trim();
    if (!output) return null;
    const parsed = safeJsonParse(output) ?? { access_token: output };
    const extracted = extractTokenLike(parsed);
    if (!extracted?.accessToken) return null;
    return { ...extracted, source: "claude-cli" };
  } catch {
    return null;
  }
}

function writeClaudeKeychainCredentials(serialized: string): boolean {
  if (process.platform !== "darwin") return false;
  try {
    const account = process.env.USER || "node-agent";
    execSync(
      `security add-generic-password -s "Claude Code-credentials" -a "${account}" -w '${serialized.replace(/'/g, "'\\''")}' -U`,
      { stdio: ["ignore", "pipe", "ignore"] }
    );
    return true;
  } catch {
    return false;
  }
}

function loadTokenFile(filePath: string, source: ExternalAuthCredentials["source"]): ExternalAuthCredentials | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = safeJsonParse(raw);
    if (!parsed) return null;
    const extracted = extractTokenLike(parsed);
    if (!extracted?.accessToken) return null;
    return { ...extracted, source };
  } catch {
    return null;
  }
}

function safeJsonParse(value: string): any | null {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function extractTokenLike(input: unknown): Omit<ExternalAuthCredentials, "source"> | null {
  if (!input || typeof input !== "object") return null;
  const direct = pickTokenFields(input as Record<string, unknown>);
  if (direct.accessToken) return direct;
  for (const value of Object.values(input as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const nested = extractTokenLike(value);
    if (nested?.accessToken) return nested;
  }
  return null;
}

function pickTokenFields(obj: Record<string, unknown>): Omit<ExternalAuthCredentials, "source"> {
  const accessToken = pickString(obj, ["access_token", "accessToken", "token", "access"]);
  const refreshToken = pickString(obj, ["refresh_token", "refreshToken", "refresh"]);
  const tokenType = pickString(obj, ["token_type", "tokenType", "type"]);
  const expiresAt = normalizeExpires(obj);
  return {
    accessToken: accessToken ?? "",
    refreshToken: refreshToken || undefined,
    tokenType: tokenType || undefined,
    expiresAt
  };
}

function normalizeExpires(obj: Record<string, unknown>): number | undefined {
  const expiresAt = pickNumber(obj, ["expires_at", "expiresAt", "expires", "expiry"]);
  if (expiresAt && expiresAt > 10000000000) return expiresAt;
  if (expiresAt && expiresAt < 10000000000) return expiresAt * 1000;
  const expiresIn = pickNumber(obj, ["expires_in", "expiresIn"]);
  if (expiresIn) return Date.now() + expiresIn * 1000;
  return undefined;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function pickNumber(obj: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function ensureDir(dir: string): void {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  } catch {
    // ignore
  }
}

function tryCommand(cmd: string): string | null {
  try {
    const output = execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] }).toString("utf8").trim();
    return output || null;
  } catch {
    return null;
  }
}
