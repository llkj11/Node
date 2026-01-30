import fs from "node:fs";
import path from "node:path";
import type { Config } from "../config/schema.js";

export type WorkspaceBootstrapResult = {
  workspaceDir: string;
  created: boolean;
  filesCreated: string[];
};

const BASE_FILES = ["AGENTS.md", "SOUL.md", "USER.md", "IDENTITY.md", "TOOLS.md", "HEARTBEAT.md", "BOOT.md"];
const OPTIONAL_FILES = ["MEMORY.md"];

export function resolveWorkspaceDir(config: Config, override?: string): string {
  if (override && override.trim()) return override;
  if (config.agent.workspaceDir && config.agent.workspaceDir.trim()) return config.agent.workspaceDir;
  return process.cwd();
}

export function ensureWorkspace(config: Config): WorkspaceBootstrapResult {
  const workspaceDir = resolveWorkspaceDir(config);
  const created = !fs.existsSync(workspaceDir);
  const filesCreated: string[] = [];

  if (!fs.existsSync(workspaceDir)) {
    fs.mkdirSync(workspaceDir, { recursive: true });
  }

  ensureDir(path.join(workspaceDir, "memory"));

  for (const file of BASE_FILES) {
    const filePath = path.join(workspaceDir, file);
    if (fs.existsSync(filePath)) continue;
    fs.writeFileSync(filePath, defaultFileContent(file), "utf8");
    filesCreated.push(file);
  }

  for (const file of OPTIONAL_FILES) {
    const filePath = path.join(workspaceDir, file);
    if (fs.existsSync(filePath)) continue;
    fs.writeFileSync(filePath, defaultFileContent(file), "utf8");
    filesCreated.push(file);
  }

  const todayMemory = path.join(workspaceDir, "memory", `${new Date().toISOString().slice(0, 10)}.md`);
  if (!fs.existsSync(todayMemory)) {
    fs.writeFileSync(todayMemory, `# ${path.basename(todayMemory, ".md")}\n\n`, "utf8");
    filesCreated.push(path.relative(workspaceDir, todayMemory));
  }

  if (created) {
    const bootstrapPath = path.join(workspaceDir, "BOOTSTRAP.md");
    if (!fs.existsSync(bootstrapPath)) {
      fs.writeFileSync(bootstrapPath, defaultBootstrapContent(), "utf8");
      filesCreated.push("BOOTSTRAP.md");
    }
  }

  return { workspaceDir, created, filesCreated };
}

export function loadWorkspaceSystemPrompt(workspaceDir: string, maxChars = 20000): string {
  const parts: string[] = [];
  for (const file of [...BASE_FILES, "MEMORY.md"]) {
    const filePath = path.join(workspaceDir, file);
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf8").trim();
    if (!content) continue;
    parts.push(`## ${file}\n${content}`);
  }

  const dailyFiles = resolveDailyMemoryFiles(workspaceDir);
  for (const filePath of dailyFiles) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf8").trim();
    if (!content) continue;
    const rel = path.relative(workspaceDir, filePath);
    parts.push(`## ${rel}\n${content}`);
  }

  const combined = parts.join("\n\n").trim();
  if (combined.length <= maxChars) return combined;
  return combined.slice(0, maxChars) + "\n\n[truncated]";
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function defaultFileContent(name: string): string {
  if (name === "AGENTS.md") {
    return `# AGENTS\n\n- Follow user instructions.\n- Use memory files for durable facts.\n`;
  }
  if (name === "SOUL.md") {
    return `# SOUL\n\nTone, voice, and boundaries.\n`;
  }
  if (name === "USER.md") {
    return `# USER\n\nUser profile and preferences.\n`;
  }
  if (name === "IDENTITY.md") {
    return `# IDENTITY\n\nAgent identity details.\n`;
  }
  if (name === "TOOLS.md") {
    return `# TOOLS\n\nNotes about local tools and workflows.\n`;
  }
  if (name === "HEARTBEAT.md") {
    return `# HEARTBEAT\n\n- Optional heartbeat checklist.\n`;
  }
  if (name === "BOOT.md") {
    return `# BOOT\n\nOptional startup checklist.\n`;
  }
  if (name === "MEMORY.md") {
    return `# MEMORY\n\nCurated long-term memory.\n`;
  }
  return `# ${name}\n`;
}

function defaultBootstrapContent(): string {
  return `# BOOTSTRAP\n\nFirst-run setup checklist.\n`;
}

function resolveDailyMemoryFiles(workspaceDir: string): string[] {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const files = [today, yesterday].map((date) => {
    const stamp = date.toISOString().slice(0, 10);
    return path.join(workspaceDir, "memory", `${stamp}.md`);
  });
  return files;
}
