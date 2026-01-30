import fs from "node:fs";
import path from "node:path";
import type { SessionMessage } from "./types.js";
import { repairTranscript } from "./repair.js";
import { compactTranscript } from "./compaction.js";

export type SessionStore = {
  load: (sessionKey: string) => Promise<SessionMessage[]>;
  append: (sessionKey: string, message: SessionMessage) => Promise<void>;
  list: () => Promise<string[]>;
  remove: (sessionKey: string) => Promise<void>;
  resolvePath: (sessionKey: string) => string;
  repair: (sessionKey: string) => Promise<void>;
  compact: (sessionKey: string, keepLast?: number) => Promise<void>;
};

export type SessionStoreOptions = {
  sessionsDir: string;
};

export function createSessionStore(options: SessionStoreOptions): SessionStore {
  const sessionsDir = options.sessionsDir;

  return {
    async load(sessionKey) {
      const filePath = resolvePath(sessionKey);
      if (!fs.existsSync(filePath)) return [];
      const lines = fs.readFileSync(filePath, "utf8").split("\n").filter(Boolean);
      const messages = lines
        .map((line) => safeParse(line))
        .filter((entry): entry is SessionMessage => Boolean(entry));
      return repairTranscript(messages).messages;
    },
    async append(sessionKey, message) {
      ensureDir();
      const filePath = resolvePath(sessionKey);
      fs.appendFileSync(filePath, `${JSON.stringify(message)}\n`, "utf8");
    },
    async list() {
      if (!fs.existsSync(sessionsDir)) return [];
      return fs
        .readdirSync(sessionsDir)
        .filter((file) => file.endsWith(".jsonl"))
        .map((file) => file.replace(/\\.jsonl$/, ""));
    },
    async remove(sessionKey) {
      const filePath = resolvePath(sessionKey);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    },
    resolvePath,
    async repair(sessionKey) {
      const filePath = resolvePath(sessionKey);
      if (!fs.existsSync(filePath)) return;
      const lines = fs.readFileSync(filePath, "utf8").split("\n").filter(Boolean);
      const messages = lines
        .map((line) => safeParse(line))
        .filter((entry): entry is SessionMessage => Boolean(entry));
      const repaired = repairTranscript(messages).messages;
      fs.writeFileSync(filePath, repaired.map((msg) => JSON.stringify(msg)).join("\n") + "\n", "utf8");
    },
    async compact(sessionKey, keepLast) {
      const filePath = resolvePath(sessionKey);
      if (!fs.existsSync(filePath)) return;
      const lines = fs.readFileSync(filePath, "utf8").split("\n").filter(Boolean);
      const messages = lines
        .map((line) => safeParse(line))
        .filter((entry): entry is SessionMessage => Boolean(entry));
      const { messages: compacted } = compactTranscript(messages, { keepLast });
      fs.writeFileSync(filePath, compacted.map((msg) => JSON.stringify(msg)).join("\n") + "\n", "utf8");
    }
  };

  function resolvePath(sessionKey: string): string {
    return path.join(sessionsDir, `${sessionKey}.jsonl`);
  }

  function ensureDir(): void {
    if (!fs.existsSync(sessionsDir)) fs.mkdirSync(sessionsDir, { recursive: true });
  }
}

function safeParse(line: string): SessionMessage | null {
  try {
    return JSON.parse(line) as SessionMessage;
  } catch {
    return null;
  }
}
