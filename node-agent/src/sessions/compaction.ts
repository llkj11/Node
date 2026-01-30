import type { SessionMessage } from "./types.js";

export type CompactionResult = {
  messages: SessionMessage[];
  summary?: string;
  dropped: number;
};

export function compactTranscript(messages: SessionMessage[], options?: { keepLast?: number }): CompactionResult {
  const keepLast = options?.keepLast ?? 20;
  if (messages.length <= keepLast) {
    return { messages, dropped: 0 };
  }
  const dropped = messages.length - keepLast;
  const kept = messages.slice(-keepLast);
  const summary = `Compacted ${dropped} messages.`;
  return {
    messages: kept,
    summary,
    dropped
  };
}
