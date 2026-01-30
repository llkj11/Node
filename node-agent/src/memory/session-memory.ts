import fs from "node:fs";
import path from "node:path";
import type { SessionMessage } from "../sessions/types.js";
import type { Config } from "../config/schema.js";
import { resolveWorkspaceDir } from "../workspace/index.js";

export function saveSessionToMemory(options: {
  config: Config;
  sessionFile: string;
  slug: string;
}): { path: string; bytes: number } | null {
  if (!fs.existsSync(options.sessionFile)) return null;
  const workspaceDir = resolveWorkspaceDir(options.config);
  const memoryDir = path.join(workspaceDir, "memory");
  ensureDir(memoryDir);
  const date = new Date().toISOString().slice(0, 10);
  const filename = `${date}-${sanitizeSlug(options.slug)}.md`;
  const filePath = path.join(memoryDir, filename);
  const content = formatSessionFile(options.sessionFile, date);
  if (!content.trim()) return null;
  fs.writeFileSync(filePath, content, "utf8");
  return { path: path.relative(workspaceDir, filePath), bytes: Buffer.byteLength(content) };
}

function formatSessionFile(sessionFile: string, date: string): string {
  const lines = fs.readFileSync(sessionFile, "utf8").split("\n").filter(Boolean);
  const messages: SessionMessage[] = [];
  for (const line of lines) {
    try {
      messages.push(JSON.parse(line) as SessionMessage);
    } catch {
      continue;
    }
  }
  const body = messages
    .map((msg) => `- [${msg.role}] ${String(msg.content ?? "").trim()}`)
    .filter((line) => line.trim() !== "- []")
    .join("\n");
  return `# ${date}\n\n${body}\n`;
}

function sanitizeSlug(input: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9_-]+/g, "_");
  return cleaned.length ? cleaned.slice(0, 40) : "session";
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}
