/**
 * Shared session manager - manages a single global session for all inputs
 * (WhatsApp, Gateway UI, etc.) with automatic compaction.
 */

import type { SessionStore } from "./store.js";
import type { SessionMessage } from "./types.js";
import {
    needsCompaction,
    compactWithSummary,
    createSummarizationPrompt,
    estimateTokenCount
} from "./compaction.js";

export const SHARED_SESSION_KEY = "shared";

export type SharedSessionOptions = {
    store: SessionStore;
    maxTokens?: number;
    keepLastMessages?: number;
    onSummarize?: (prompt: string) => Promise<string>;
    onCompactionStart?: () => void;
    onCompactionComplete?: (dropped: number) => void;
};

export type SharedSessionManager = {
    /** Get all messages in the shared session */
    getMessages: () => Promise<SessionMessage[]>;

    /** Append a message and trigger compaction if needed */
    append: (message: SessionMessage) => Promise<void>;

    /** Get current token estimate */
    getEstimatedTokens: () => Promise<number>;

    /** Force compaction */
    forceCompact: () => Promise<void>;

    /** Clear the shared session */
    clear: () => Promise<void>;

    /** Get session stats */
    getStats: () => Promise<{
        messageCount: number;
        estimatedTokens: number;
        lastCompactionAt: number | null;
        compactionCount: number;
    }>;
};

export function createSharedSessionManager(options: SharedSessionOptions): SharedSessionManager {
    const {
        store,
        maxTokens = 100000,
        keepLastMessages = 30,
        onSummarize,
        onCompactionStart,
        onCompactionComplete
    } = options;

    let lastCompactionAt: number | null = null;
    let compactionCount = 0;
    let isCompacting = false;

    async function maybeCompact(messages: SessionMessage[]): Promise<void> {
        if (isCompacting) return;
        if (!needsCompaction(messages, maxTokens)) return;

        isCompacting = true;
        onCompactionStart?.();

        try {
            if (onSummarize) {
                // Use LLM summarization
                const result = await compactWithSummary(messages, {
                    keepLast: keepLastMessages,
                    onSummarize: async (toSummarize) => {
                        const prompt = createSummarizationPrompt(toSummarize);
                        return onSummarize(prompt);
                    }
                });

                // Rewrite the session file with compacted messages
                await store.remove(SHARED_SESSION_KEY);
                for (const msg of result.messages) {
                    await store.append(SHARED_SESSION_KEY, msg);
                }

                compactionCount++;
                lastCompactionAt = Date.now();
                onCompactionComplete?.(result.dropped);
            } else {
                // Simple compaction without summarization
                await store.compact(SHARED_SESSION_KEY, keepLastMessages);
                compactionCount++;
                lastCompactionAt = Date.now();
                onCompactionComplete?.(messages.length - keepLastMessages);
            }
        } finally {
            isCompacting = false;
        }
    }

    return {
        async getMessages() {
            return store.load(SHARED_SESSION_KEY);
        },

        async append(message) {
            await store.append(SHARED_SESSION_KEY, message);

            // Check if we need compaction after append
            const messages = await store.load(SHARED_SESSION_KEY);
            await maybeCompact(messages);
        },

        async getEstimatedTokens() {
            const messages = await store.load(SHARED_SESSION_KEY);
            return estimateTokenCount(messages);
        },

        async forceCompact() {
            const messages = await store.load(SHARED_SESSION_KEY);
            if (messages.length > keepLastMessages) {
                isCompacting = false; // Override lock for forced compaction
                await maybeCompact(messages);
            }
        },

        async clear() {
            await store.remove(SHARED_SESSION_KEY);
            lastCompactionAt = null;
            compactionCount = 0;
        },

        async getStats() {
            const messages = await store.load(SHARED_SESSION_KEY);
            return {
                messageCount: messages.length,
                estimatedTokens: estimateTokenCount(messages),
                lastCompactionAt,
                compactionCount
            };
        }
    };
}
