import type { Config } from "../config/schema.js";

export type Logger = {
  info: (msg: string, meta?: Record<string, unknown>) => void;
  warn: (msg: string, meta?: Record<string, unknown>) => void;
  error: (msg: string, meta?: Record<string, unknown>) => void;
};

export function createLogger(_config: Config): Logger {
  return {
    info: (msg, meta) => console.log(msg, meta ?? ""),
    warn: (msg, meta) => console.warn(msg, meta ?? ""),
    error: (msg, meta) => console.error(msg, meta ?? "")
  };
}
