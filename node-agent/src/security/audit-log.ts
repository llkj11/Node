import fs from "node:fs";
import path from "node:path";

export type AuditEvent = {
  timestamp: string;
  action: string;
  toolName?: string;
  toolCallId?: string;
  approvalId?: string;
  status?: string;
  details?: Record<string, unknown>;
};

export type AuditLogger = {
  record: (event: Omit<AuditEvent, "timestamp">) => void;
};

export type AuditLoggerOptions = {
  filePath: string;
};

export function createAuditLogger(options: AuditLoggerOptions): AuditLogger {
  ensureDir(path.dirname(options.filePath));

  return {
    record(event) {
      const payload: AuditEvent = {
        timestamp: new Date().toISOString(),
        ...event
      };
      fs.appendFileSync(options.filePath, `${JSON.stringify(payload)}\n`, "utf8");
    }
  };
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}
