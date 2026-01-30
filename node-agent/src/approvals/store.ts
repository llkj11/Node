import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export type ApprovalStatus = "pending" | "approved" | "denied";

export type ApprovalEntry = {
  id: string;
  toolName: string;
  input: Record<string, unknown>;
  status: ApprovalStatus;
  createdAt: string;
  resolvedAt?: string;
  reason?: string;
};

export type ApprovalStore = {
  list: (status?: ApprovalStatus) => ApprovalEntry[];
  get: (id: string) => ApprovalEntry | undefined;
  add: (entry: Omit<ApprovalEntry, "id" | "status" | "createdAt">) => ApprovalEntry;
  approve: (id: string) => ApprovalEntry | undefined;
  deny: (id: string, reason?: string) => ApprovalEntry | undefined;
  remove: (id: string) => void;
};

export type ApprovalStoreOptions = {
  filePath: string;
};

export function createApprovalStore(options: ApprovalStoreOptions): ApprovalStore {
  const filePath = options.filePath;
  ensureDir(path.dirname(filePath));

  return {
    list(status) {
      const entries = readEntries();
      if (!status) return entries;
      return entries.filter((entry) => entry.status === status);
    },
    get(id) {
      return readEntries().find((entry) => entry.id === id);
    },
    add(entry) {
      const entries = readEntries();
      const created: ApprovalEntry = {
        id: randomUUID(),
        toolName: entry.toolName,
        input: entry.input,
        status: "pending",
        createdAt: new Date().toISOString()
      };
      entries.push(created);
      writeEntries(entries);
      return created;
    },
    approve(id) {
      return updateEntry(id, "approved");
    },
    deny(id, reason) {
      return updateEntry(id, "denied", reason);
    },
    remove(id) {
      const entries = readEntries().filter((entry) => entry.id !== id);
      writeEntries(entries);
    }
  };

  function updateEntry(id: string, status: ApprovalStatus, reason?: string): ApprovalEntry | undefined {
    const entries = readEntries();
    const idx = entries.findIndex((entry) => entry.id === id);
    if (idx === -1) return undefined;
    const updated: ApprovalEntry = {
      ...entries[idx],
      status,
      resolvedAt: new Date().toISOString(),
      reason
    };
    entries[idx] = updated;
    writeEntries(entries);
    return updated;
  }

  function readEntries(): ApprovalEntry[] {
    if (!fs.existsSync(filePath)) return [];
    try {
      const raw = fs.readFileSync(filePath, "utf8");
      if (!raw.trim()) return [];
      return JSON.parse(raw) as ApprovalEntry[];
    } catch {
      return [];
    }
  }

  function writeEntries(entries: ApprovalEntry[]): void {
    fs.writeFileSync(filePath, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
  }

  function ensureDir(dirPath: string): void {
    if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
  }
}
