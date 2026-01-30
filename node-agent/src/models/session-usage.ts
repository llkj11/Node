/**
 * Session Usage Tracker
 * 
 * Tracks accumulated token usage per session.
 */

import type { TokenUsage } from "./types.js";

export type SessionUsage = {
    sessionKey: string;
    requests: number;
    totalInput: number;
    totalOutput: number;
    totalCacheRead: number;
    totalCacheWrite: number;
    models: Map<string, { input: number; output: number; requests: number }>;
    startedAt: number;
    lastRequestAt: number;
};

const sessionUsage = new Map<string, SessionUsage>();

/**
 * Record usage from a model request.
 */
export function recordUsage(
    sessionKey: string,
    model: string | undefined,
    usage: TokenUsage | undefined
): void {
    let session = sessionUsage.get(sessionKey);
    if (!session) {
        session = {
            sessionKey,
            requests: 0,
            totalInput: 0,
            totalOutput: 0,
            totalCacheRead: 0,
            totalCacheWrite: 0,
            models: new Map(),
            startedAt: Date.now(),
            lastRequestAt: Date.now()
        };
        sessionUsage.set(sessionKey, session);
    }

    session.requests++;
    session.lastRequestAt = Date.now();

    if (usage) {
        if (usage.input) session.totalInput += usage.input;
        if (usage.output) session.totalOutput += usage.output;
        if (usage.cacheRead) session.totalCacheRead += usage.cacheRead;
        if (usage.cacheWrite) session.totalCacheWrite += usage.cacheWrite;

        if (model) {
            const modelStats = session.models.get(model) ?? { input: 0, output: 0, requests: 0 };
            modelStats.input += usage.input ?? 0;
            modelStats.output += usage.output ?? 0;
            modelStats.requests++;
            session.models.set(model, modelStats);
        }
    }
}

/**
 * Get usage for a session.
 */
export function getSessionUsage(sessionKey: string): SessionUsage | undefined {
    return sessionUsage.get(sessionKey);
}

/**
 * Get all session usages.
 */
export function getAllSessionUsages(): SessionUsage[] {
    return Array.from(sessionUsage.values());
}

/**
 * Clear usage for a session.
 */
export function clearSessionUsage(sessionKey: string): void {
    sessionUsage.delete(sessionKey);
}

/**
 * Get total usage across all sessions.
 */
export function getTotalUsage(): {
    requests: number;
    totalInput: number;
    totalOutput: number;
    totalCacheRead: number;
    totalCacheWrite: number;
} {
    let requests = 0;
    let totalInput = 0;
    let totalOutput = 0;
    let totalCacheRead = 0;
    let totalCacheWrite = 0;

    for (const session of sessionUsage.values()) {
        requests += session.requests;
        totalInput += session.totalInput;
        totalOutput += session.totalOutput;
        totalCacheRead += session.totalCacheRead;
        totalCacheWrite += session.totalCacheWrite;
    }

    return { requests, totalInput, totalOutput, totalCacheRead, totalCacheWrite };
}

/**
 * Format session usage for display.
 */
export function formatSessionUsage(session: SessionUsage): string {
    const parts: string[] = [];

    parts.push(`${session.requests} requests`);

    if (session.totalInput > 0 || session.totalOutput > 0) {
        parts.push(`${formatCount(session.totalInput)} in / ${formatCount(session.totalOutput)} out`);
    }

    if (session.totalCacheRead > 0) {
        parts.push(`${formatCount(session.totalCacheRead)} cached`);
    }

    return parts.join(" | ");
}

function formatCount(count: number): string {
    if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
    if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
    return String(count);
}
