import fs from "node:fs";
import path from "node:path";
import type { MemoryDocument, MemoryStore } from "./store.js";
import type { Config } from "../config/schema.js";
import { resolveWorkspaceDir } from "../workspace/index.js";

export type MemorySearchSource = "memory" | "session";

export type WorkspaceMemorySyncOptions = {
  config: Config;
  workspaceDir?: string;
  memoryStore: MemoryStore;
};

export type MemoryAppendOptions = {
  config: Config;
  workspaceDir?: string;
  path?: string;
  content: string;
};

export type MemoryGetOptions = {
  config: Config;
  workspaceDir?: string;
  path: string;
  startLine?: number;
  limit?: number;
};

export async function syncWorkspaceMemory(options: WorkspaceMemorySyncOptions): Promise<{ indexed: number }> {
  const workspaceDir = resolveWorkspaceDir(options.config, options.workspaceDir);
  const files = listMemoryFiles(workspaceDir);
  const docs: MemoryDocument[] = [];
  for (const file of files) {
    const relPath = path.relative(workspaceDir, file);
    const lines = readLines(file);
    if (lines.length === 0) continue;
    const chunks = chunkLines(lines, 1200, 40);
    for (const chunk of chunks) {
      const content = chunk.lines.join("\n").trim();
      if (!content) continue;
      docs.push({
        id: `memory:${relPath}:${chunk.startLine}-${chunk.endLine}`,
        content,
        metadata: {
          source: "memory",
          path: relPath,
          lineStart: chunk.startLine,
          lineEnd: chunk.endLine
        }
      });
    }
  }
  await options.memoryStore.replaceBySource("memory", docs);
  return { indexed: docs.length };
}

export function appendMemory(options: MemoryAppendOptions): { path: string; appended: number } {
  const workspaceDir = resolveWorkspaceDir(options.config, options.workspaceDir);
  const relativePath = resolveMemoryPath(options.path);
  const absolutePath = path.join(workspaceDir, relativePath);
  ensureDir(path.dirname(absolutePath));
  const content = options.content.trim();
  if (!content) return { path: relativePath, appended: 0 };
  if (!fs.existsSync(absolutePath)) {
    fs.writeFileSync(absolutePath, defaultMemoryHeader(relativePath), "utf8");
  }
  const payload = content.endsWith("\n") ? content : `${content}\n`;
  fs.appendFileSync(absolutePath, payload, "utf8");
  const appended = payload.split("\n").filter(Boolean).length;
  return { path: relativePath, appended };
}

export function getMemoryFile(options: MemoryGetOptions): { path: string; content: string; startLine: number; endLine: number } {
  const workspaceDir = resolveWorkspaceDir(options.config, options.workspaceDir);
  const relativePath = resolveMemoryPath(options.path);
  const absolutePath = path.join(workspaceDir, relativePath);
  if (!fs.existsSync(absolutePath)) {
    return { path: relativePath, content: "", startLine: 1, endLine: 0 };
  }
  const lines = readLines(absolutePath);
  const start = Math.max(1, options.startLine ?? 1);
  const limit = Math.max(1, options.limit ?? lines.length);
  const slice = lines.slice(start - 1, start - 1 + limit);
  return {
    path: relativePath,
    content: slice.join("\n"),
    startLine: start,
    endLine: start - 1 + slice.length
  };
}

export function resolveMemoryPath(input?: string): string {
  if (!input || input === "daily") {
    const today = new Date().toISOString().slice(0, 10);
    return path.join("memory", `${today}.md`);
  }
  const cleaned = input.replace(/^[./\\\\]+/g, "");
  const normalized = cleaned.replace(/\\\\/g, "/");
  if (normalized === "MEMORY.md") return normalized;
  if (!normalized.startsWith("memory/")) {
    throw new Error("memory path must be MEMORY.md or under memory/");
  }
  if (!normalized.endsWith(".md")) {
    throw new Error("memory path must end with .md");
  }
  if (normalized.includes("..")) {
    throw new Error("memory path traversal is not allowed");
  }
  return normalized;
}

function listMemoryFiles(workspaceDir: string): string[] {
  const files: string[] = [];
  const memoryRoot = path.join(workspaceDir, "memory");
  const memoryFile = path.join(workspaceDir, "MEMORY.md");
  if (fs.existsSync(memoryFile)) files.push(memoryFile);
  if (fs.existsSync(memoryRoot)) {
    walk(memoryRoot, files);
  }
  return files.filter((file) => file.endsWith(".md"));
}

function walk(dirPath: string, files: string[]): void {
  for (const entry of fs.readdirSync(dirPath)) {
    const resolved = path.join(dirPath, entry);
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      walk(resolved, files);
    } else {
      files.push(resolved);
    }
  }
}

function readLines(filePath: string): string[] {
  return fs.readFileSync(filePath, "utf8").split(/\r?\n/);
}

function chunkLines(lines: string[], maxChars: number, maxLines: number): Array<{
  lines: string[];
  startLine: number;
  endLine: number;
}> {
  const chunks: Array<{ lines: string[]; startLine: number; endLine: number }> = [];
  let buffer: string[] = [];
  let charCount = 0;
  let startLine = 1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (buffer.length === 0) startLine = i + 1;
    buffer.push(line);
    charCount += line.length + 1;
    const reachedLimit = buffer.length >= maxLines || charCount >= maxChars;
    if (reachedLimit) {
      chunks.push({ lines: buffer, startLine, endLine: i + 1 });
      buffer = [];
      charCount = 0;
    }
  }
  if (buffer.length) {
    chunks.push({ lines: buffer, startLine, endLine: lines.length });
  }
  return chunks;
}

function defaultMemoryHeader(relativePath: string): string {
  if (relativePath.startsWith("memory/")) {
    const title = path.basename(relativePath, ".md");
    return `# ${title}\n\n`;
  }
  if (relativePath === "MEMORY.md") {
    return "# MEMORY\n\n";
  }
  return "";
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}
