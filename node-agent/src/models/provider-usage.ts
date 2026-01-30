/**
 * Provider Usage Tracking
 * 
 * Fetches subscription quota/usage from provider APIs.
 * Patterns adapted from MoltBot's provider-usage.fetch.* modules.
 */

export type UsageWindow = {
    label: string;
    usedPercent: number;
};

export type ProviderUsageSnapshot = {
    provider: string;
    displayName: string;
    windows: UsageWindow[];
    error?: string;
};

const PROVIDER_LABELS: Record<string, string> = {
    gemini: "Gemini",
    anthropic: "Anthropic",
    openai: "OpenAI"
};

function clampPercent(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(100, value));
}

/**
 * Fetch Gemini subscription quota from Google Cloud Code API.
 * Uses the cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota endpoint.
 */
export async function fetchGeminiUsage(
    token: string,
    timeoutMs = 5000
): Promise<ProviderUsageSnapshot> {
    const provider = "gemini";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(
            "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota",
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json"
                },
                body: "{}",
                signal: controller.signal
            }
        );

        if (!res.ok) {
            return {
                provider,
                displayName: PROVIDER_LABELS[provider],
                windows: [],
                error: `HTTP ${res.status}`
            };
        }

        const data = (await res.json()) as {
            buckets?: Array<{ modelId?: string; remainingFraction?: number }>;
        };

        const quotas: Record<string, number> = {};
        for (const bucket of data.buckets || []) {
            const model = bucket.modelId || "unknown";
            const frac = bucket.remainingFraction ?? 1;
            if (!quotas[model] || frac < quotas[model]) quotas[model] = frac;
        }

        const windows: UsageWindow[] = [];
        let proMin = 1;
        let flashMin = 1;
        let hasPro = false;
        let hasFlash = false;

        for (const [model, frac] of Object.entries(quotas)) {
            const lower = model.toLowerCase();
            if (lower.includes("pro")) {
                hasPro = true;
                if (frac < proMin) proMin = frac;
            }
            if (lower.includes("flash")) {
                hasFlash = true;
                if (frac < flashMin) flashMin = frac;
            }
        }

        if (hasPro) {
            windows.push({
                label: "Pro",
                usedPercent: clampPercent((1 - proMin) * 100)
            });
        }
        if (hasFlash) {
            windows.push({
                label: "Flash",
                usedPercent: clampPercent((1 - flashMin) * 100)
            });
        }

        return { provider, displayName: PROVIDER_LABELS[provider], windows };
    } catch (err) {
        const message = err instanceof Error ? err.message : "unknown error";
        return {
            provider,
            displayName: PROVIDER_LABELS[provider],
            windows: [],
            error: message
        };
    } finally {
        clearTimeout(timeout);
    }
}

/**
 * Fetch Anthropic subscription usage (Claude API usage limits).
 * Uses the Anthropic admin API if available.
 */
export async function fetchAnthropicUsage(
    token: string,
    timeoutMs = 5000
): Promise<ProviderUsageSnapshot> {
    const provider = "anthropic";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        // Anthropic usage endpoint for subscription accounts
        const res = await fetch("https://api.anthropic.com/v1/usage", {
            method: "GET",
            headers: {
                Authorization: `Bearer ${token}`,
                "anthropic-version": "2023-06-01"
            },
            signal: controller.signal
        });

        if (!res.ok) {
            return {
                provider,
                displayName: PROVIDER_LABELS[provider],
                windows: [],
                error: `HTTP ${res.status}`
            };
        }

        const data = (await res.json()) as {
            usage?: { used?: number; limit?: number; period?: string };
        };

        const windows: UsageWindow[] = [];
        if (data.usage?.limit && data.usage.limit > 0) {
            const used = data.usage.used ?? 0;
            windows.push({
                label: data.usage.period || "Current",
                usedPercent: clampPercent((used / data.usage.limit) * 100)
            });
        }

        return { provider, displayName: PROVIDER_LABELS[provider], windows };
    } catch (err) {
        const message = err instanceof Error ? err.message : "unknown error";
        return {
            provider,
            displayName: PROVIDER_LABELS[provider],
            windows: [],
            error: message
        };
    } finally {
        clearTimeout(timeout);
    }
}

/**
 * Fetch all provider usage snapshots.
 */
export async function fetchAllProviderUsage(tokens: {
    gemini?: string;
    anthropic?: string;
    openai?: string;
}): Promise<ProviderUsageSnapshot[]> {
    const results: ProviderUsageSnapshot[] = [];

    const tasks: Promise<ProviderUsageSnapshot | null>[] = [];

    if (tokens.gemini) {
        tasks.push(fetchGeminiUsage(tokens.gemini));
    }
    if (tokens.anthropic) {
        tasks.push(fetchAnthropicUsage(tokens.anthropic));
    }

    const snapshots = await Promise.all(tasks);
    for (const snapshot of snapshots) {
        if (snapshot) results.push(snapshot);
    }

    return results;
}

/**
 * Format provider usage for display.
 */
export function formatProviderUsage(snapshots: ProviderUsageSnapshot[]): string {
    if (snapshots.length === 0) return "No usage data available";

    const lines: string[] = [];
    for (const snapshot of snapshots) {
        if (snapshot.error) {
            lines.push(`${snapshot.displayName}: ${snapshot.error}`);
            continue;
        }
        if (snapshot.windows.length === 0) {
            lines.push(`${snapshot.displayName}: No quota data`);
            continue;
        }
        const parts = snapshot.windows.map(
            (w) => `${w.label}: ${w.usedPercent.toFixed(0)}% used`
        );
        lines.push(`${snapshot.displayName}: ${parts.join(", ")}`);
    }

    return lines.join("\n");
}
