import fs from "node:fs";
import path from "node:path";
import JSON5 from "json5";
import type { Config } from "../config/schema.js";
import { expandHome } from "../utils/config.js";

export function resolveConfigPath(config: Config): string {
  const envPath = process.env.NODE_AGENT_CONFIG;
  if (envPath && envPath.trim()) return expandHome(envPath.trim());
  return path.join(expandHome(config.dataDir), "config.json5");
}

export function readConfigFile(
  config: Config
): { path: string; config: Record<string, unknown> | null; source: "file" | "runtime" } {
  const configPath = resolveConfigPath(config);
  if (!fs.existsSync(configPath)) {
    return { path: configPath, config: config as unknown as Record<string, unknown>, source: "runtime" };
  }
  try {
    const raw = fs.readFileSync(configPath, "utf8");
    const parsed = JSON5.parse(raw) as Record<string, unknown>;
    return { path: configPath, config: parsed, source: "file" };
  } catch {
    return { path: configPath, config: null, source: "file" };
  }
}

export function writeConfigFile(config: Config, nextConfig: Record<string, unknown>): { path: string; ok: boolean } {
  const configPath = resolveConfigPath(config);
  try {
    const dir = path.dirname(configPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const serializer =
      typeof (JSON5 as any).stringify === "function"
        ? (JSON5 as any).stringify
        : (value: unknown, space?: number) => JSON.stringify(value, null, space);
    const payload = serializer(nextConfig, null, 2);
    fs.writeFileSync(configPath, payload, "utf8");
    return { path: configPath, ok: true };
  } catch {
    return { path: configPath, ok: false };
  }
}
