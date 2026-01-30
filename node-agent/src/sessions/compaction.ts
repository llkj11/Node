import type { SessionMessage } from "./types.js";

export type CompactionResult = {
  messages: SessionMessage[];
  summary?: string;
  dropped: number;
};

export type CompactionOptions = {
  keepLast?: number;
  maxTokens?: number;
  onSummarize?: (messages: SessionMessage[]) => Promise<string>;
};

const DEFAULT_KEEP_LAST = 20;
const ESTIMATED_TOKENS_PER_CHAR = 0.25; // Conservative estimate

/**
 * Estimate token count for messages (rough approximation).
 */
export function estimateTokenCount(messages: SessionMessage[]): number {
  return messages.reduce((sum, msg) => {
    const contentLength = typeof msg.content === "string"
      ? msg.content.length
      : JSON.stringify(msg.content).length;
    return sum + Math.ceil(contentLength * ESTIMATED_TOKENS_PER_CHAR);
  }, 0);
}

/**
 * Simple compaction: keep last N messages.
 */
export function compactTranscript(
  messages: SessionMessage[],
  options?: CompactionOptions
): CompactionResult {
  const keepLast = options?.keepLast ?? DEFAULT_KEEP_LAST;

  if (messages.length <= keepLast) {
    return { messages, dropped: 0 };
  }

  const dropped = messages.length - keepLast;
  const kept = messages.slice(-keepLast);
  const summary = `[Previous ${dropped} messages compacted]`;

  return {
    messages: kept,
    summary,
    dropped
  };
}

/**
 * Compact with LLM summarization of dropped messages.
 * Falls back to simple compaction if summarization fails.
 */
export async function compactWithSummary(
  messages: SessionMessage[],
  options: CompactionOptions & { onSummarize: (messages: SessionMessage[]) => Promise<string> }
): Promise<CompactionResult> {
  const keepLast = options.keepLast ?? DEFAULT_KEEP_LAST;

  if (messages.length <= keepLast) {
    return { messages, dropped: 0 };
  }

  const toSummarize = messages.slice(0, -keepLast);
  const kept = messages.slice(-keepLast);

  try {
    const summary = await options.onSummarize(toSummarize);

    // Prepend summary as a system message
    const summaryMessage: SessionMessage = {
      role: "system",
      content: `[Context Summary]\n${summary}`,
      timestamp: Date.now()
    };

    return {
      messages: [summaryMessage, ...kept],
      summary,
      dropped: toSummarize.length
    };
  } catch (err) {
    console.warn("LLM summarization failed, falling back to simple compaction:", err);
    return compactTranscript(messages, options);
  }
}

/**
 * Check if compaction is needed based on estimated token count.
 */
export function needsCompaction(
  messages: SessionMessage[],
  maxTokens: number = 100000
): boolean {
  const estimated = estimateTokenCount(messages);
  // Trigger compaction when we exceed 75% of max
  return estimated > maxTokens * 0.75;
}

/**
 * Create a summarization prompt for the LLM.
 */
export function createSummarizationPrompt(messages: SessionMessage[]): string {
  const transcript = messages
    .map(m => `[${m.role}]: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`)
    .join("\n\n");

  return `Summarize the following conversation history concisely. 
Focus on:
- Key decisions made
- Important context and facts established  
- Any pending tasks or action items
- Technical details that might be referenced later

Conversation:
${transcript}

Provide a clear, structured summary:`;
}
