import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { Skill, SkillMetadata } from "./types.js";

export type SkillLoadOptions = {
  enabled?: string[];
  disabled?: string[];
};

const FRONTMATTER_REGEX = /^---\n([\s\S]*?)\n---\n?/;

export async function loadSkills(paths: string[], options: SkillLoadOptions = {}): Promise<Skill[]> {
  const files = collectSkillFiles(paths);
  const enabledSet = new Set((options.enabled ?? []).map((v) => v.toLowerCase()));
  const disabledSet = new Set((options.disabled ?? []).map((v) => v.toLowerCase()));
  const skills: Skill[] = [];

  for (const file of files) {
    const raw = fs.readFileSync(file, "utf8");
    const { metadata, body } = parseFrontmatter(raw, file);
    const name = metadata.name || path.basename(file, path.extname(file));
    const normalizedName = name.toLowerCase();

    if (metadata.enabled === false) continue;
    if (disabledSet.has(normalizedName)) continue;
    if (enabledSet.size > 0 && !enabledSet.has(normalizedName)) continue;

    skills.push({
      id: normalizedName,
      filePath: file,
      metadata: { ...metadata, name },
      content: body.trim()
    });
  }

  return skills;
}

function collectSkillFiles(pathsList: string[]): string[] {
  const files: string[] = [];
  for (const entry of pathsList) {
    if (!entry) continue;
    if (!fs.existsSync(entry)) continue;
    const stat = fs.statSync(entry);
    if (stat.isFile()) {
      if (entry.endsWith(".md")) files.push(entry);
      continue;
    }
    if (stat.isDirectory()) {
      walkDir(entry, files);
    }
  }
  return files;
}

function walkDir(dirPath: string, out: string[]): void {
  const entries = fs.readdirSync(dirPath);
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      walkDir(fullPath, out);
    } else if (stat.isFile() && fullPath.endsWith(".md")) {
      out.push(fullPath);
    }
  }
}

function parseFrontmatter(raw: string, filePath: string): { metadata: SkillMetadata; body: string } {
  const match = raw.match(FRONTMATTER_REGEX);
  if (!match) {
    return { metadata: { name: path.basename(filePath, path.extname(filePath)) }, body: raw };
  }
  const frontmatter = match[1];
  const body = raw.slice(match[0].length);
  let metadata: SkillMetadata = { name: path.basename(filePath, path.extname(filePath)) };
  try {
    const parsed = YAML.parse(frontmatter) as SkillMetadata;
    if (parsed && typeof parsed === "object") {
      metadata = { ...metadata, ...parsed };
    }
  } catch {
    // ignore invalid frontmatter
  }
  if (metadata.enabled === undefined && (metadata as any).disabled === true) {
    metadata.enabled = false;
  }
  return { metadata, body };
}
