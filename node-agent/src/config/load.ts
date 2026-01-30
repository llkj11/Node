import fs from "node:fs";
import path from "node:path";
import JSON5 from "json5";
import { DEFAULT_CONFIG } from "./defaults.js";
import type { Config } from "./schema.js";
import { deepMerge, expandHome, mapValues } from "../utils/config.js";

const CONFIG_ENV_VAR = "NODE_AGENT_CONFIG";

export function loadConfig(): Config {
  const defaultConfig = mapValues(DEFAULT_CONFIG);
  const configPath = resolveConfigPath(defaultConfig);
  const fileConfig = readConfigFile(configPath);
  const merged = deepMerge(defaultConfig, fileConfig);
  return resolveDerivedPaths(merged);
}

function resolveConfigPath(config: Config): string {
  const envPath = process.env[CONFIG_ENV_VAR];
  if (envPath) return expandHome(envPath);
  const dataDir = expandHome(config.dataDir);
  return path.join(dataDir, "config.json5");
}

function readConfigFile(configPath: string): Partial<Config> {
  if (!fs.existsSync(configPath)) return {};
  const raw = fs.readFileSync(configPath, "utf8");
  const parsed = JSON5.parse(raw) as Partial<Config>;
  return mapValues(parsed);
}

function resolveDerivedPaths(config: Config): Config {
  const dataDir = expandHome(config.dataDir);
  const agentId = config.agentId;
  const resolved = { ...config };
  resolved.dataDir = dataDir;
  resolved.agent.workspaceDir = expandHome(resolved.agent.workspaceDir || "");
  resolved.models.auth.profilesFile = expandHome(
    resolved.models.auth.profilesFile || path.join(dataDir, "agents", agentId, "auth.json")
  );
  resolved.models.auth.encryption.keyFile = expandHome(resolved.models.auth.encryption.keyFile || "");
  resolved.sessions.dir = expandHome(resolved.sessions.dir || path.join(dataDir, "agents", agentId, "sessions"));
  resolved.memory.dir = expandHome(resolved.memory.dir || path.join(dataDir, "agents", agentId, "memory"));
  resolved.memory.indexFile = expandHome(
    resolved.memory.indexFile || path.join(resolved.memory.dir, "index.jsonl")
  );
  resolved.cron.jobsFile = expandHome(resolved.cron.jobsFile || path.join(dataDir, "cron", "jobs.json"));
  resolved.skills.loadDirs = resolved.skills.loadDirs.map((dir) => expandHome(dir));
  resolved.skills.enabled = resolved.skills.enabled ?? [];
  resolved.skills.disabled = resolved.skills.disabled ?? [];
  resolved.integrations.whatsapp.authDir = expandHome(
    resolved.integrations.whatsapp.authDir || path.join(dataDir, "whatsapp", "auth")
  );
  resolved.integrations.whatsapp.sessionsFile = expandHome(
    resolved.integrations.whatsapp.sessionsFile || path.join(dataDir, "whatsapp", "sessions.json")
  );
  resolved.approvals.file = expandHome(resolved.approvals.file || path.join(dataDir, "approvals.json"));
  resolved.audit.file = expandHome(resolved.audit.file || path.join(dataDir, "audit", "events.jsonl"));
  resolved.sandbox.allowedRoots = (resolved.sandbox.allowedRoots ?? ["."]).map((root) =>
    expandHome(root)
  );
  return resolved;
}
