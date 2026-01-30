import type { SessionMessage } from "./types.js";

export type RepairResult = {
  messages: SessionMessage[];
  removed: number;
};

export function repairTranscript(messages: SessionMessage[]): RepairResult {
  const repaired: SessionMessage[] = [];
  let removed = 0;

  for (const message of messages) {
    if (!message || !message.role) {
      removed += 1;
      continue;
    }
    if (typeof message.content !== "string" || message.content.trim().length === 0) {
      removed += 1;
      continue;
    }

    if (message.role === "tool") {
      if (!isValidToolPayload(message.content)) {
        removed += 1;
        continue;
      }
      const prev = repaired[repaired.length - 1];
      if (!prev || prev.role !== "assistant") {
        removed += 1;
        continue;
      }
    }

    if (repaired.length === 0) {
      repaired.push(message);
      continue;
    }

    const prev = repaired[repaired.length - 1];
    if (prev.role === message.role && message.role !== "system") {
      repaired[repaired.length - 1] = message;
      removed += 1;
      continue;
    }

    repaired.push(message);
  }

  return { messages: repaired, removed };
}

function isValidToolPayload(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as { id?: string; name?: string; output?: unknown };
    return typeof parsed.id === "string" && parsed.id.length > 0 && typeof parsed.name === "string";
  } catch {
    return false;
  }
}
