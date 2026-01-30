import path from "node:path";
import type { SandboxPolicy } from "./sandbox.js";

export type SandboxCheckResult = { ok: true } | { ok: false; reason: string };

const EXEC_TOOLS = new Set(["exec", "process", "shell", "bash"]);
const PATH_KEYS = ["path", "paths", "file", "files", "cwd"];

export function checkSandbox(policy: SandboxPolicy, toolName: string, input: Record<string, unknown>): SandboxCheckResult {
  if (EXEC_TOOLS.has(toolName.toLowerCase()) && !policy.allowExec) {
    return { ok: false, reason: "exec_not_allowed" };
  }

  const paths = extractPaths(input);
  if (paths.length === 0) return { ok: true };

  for (const candidate of paths) {
    if (!isPathAllowed(policy.allowedRoots, candidate)) {
      return { ok: false, reason: `path_not_allowed:${candidate}` };
    }
  }

  return { ok: true };
}

function extractPaths(input: Record<string, unknown>): string[] {
  const paths: string[] = [];
  for (const key of PATH_KEYS) {
    const value = input[key];
    if (typeof value === "string") {
      paths.push(value);
    } else if (Array.isArray(value)) {
      for (const entry of value) {
        if (typeof entry === "string") paths.push(entry);
      }
    }
  }
  return paths;
}

function isPathAllowed(roots: string[], candidate: string): boolean {
  const resolvedCandidate = path.resolve(candidate);
  for (const root of roots) {
    const resolvedRoot = path.resolve(root);
    if (resolvedCandidate === resolvedRoot) return true;
    if (resolvedCandidate.startsWith(resolvedRoot + path.sep)) return true;
  }
  return false;
}
