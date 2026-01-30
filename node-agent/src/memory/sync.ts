import fs from "node:fs";
import path from "node:path";
import type { MemoryStore, MemoryDocument } from "./store.js";

export type SessionSyncOptions = {
  sessionsDir: string;
  memoryStore: MemoryStore;
};

export async function syncSessionsToMemory(options: SessionSyncOptions): Promise<void> {
  const files = listSessionFiles(options.sessionsDir);
  const docs: MemoryDocument[] = [];
  for (const file of files) {
    const sessionKey = path.basename(file, ".jsonl");
    const content = readSessionContent(file);
    if (!content) continue;
    const doc: MemoryDocument = {
      id: `session:${sessionKey}`,
      content,
      metadata: { sessionKey, source: "session" }
    };
    docs.push(doc);
  }
  await options.memoryStore.replaceBySource("session", docs);
}

function listSessionFiles(sessionsDir: string): string[] {
  if (!fs.existsSync(sessionsDir)) return [];
  return fs
    .readdirSync(sessionsDir)
    .filter((file) => file.endsWith(".jsonl"))
    .map((file) => path.join(sessionsDir, file));
}

function readSessionContent(filePath: string): string {
  const lines = fs.readFileSync(filePath, "utf8").split("\n").filter(Boolean);
  const chunks: string[] = [];
  for (const line of lines) {
    try {
      const msg = JSON.parse(line) as { role?: string; content?: string };
      if (msg?.content) {
        chunks.push(`[${msg.role ?? "unknown"}] ${msg.content}`);
      }
    } catch {
      continue;
    }
  }
  return chunks.join("\n");
}
