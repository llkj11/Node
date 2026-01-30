/**
 * LLM-based summarization for session compaction.
 * Uses the active provider to generate structured summaries.
 */

import type { ProviderRegistry } from "../models/providers.js";
import type { ModelProvider } from "../models/types.js";
import type { Config } from "../config/schema.js";
import { resolveActivePreset } from "../models/preset-resolver.js";

const SUMMARIZATION_PROMPT = `The messages above are a conversation to summarize. Create a structured context checkpoint summary that another LLM will use to continue the work.

Use this EXACT format:

## Goal
[What is the user trying to accomplish?]

## Constraints & Preferences
- [Any constraints, preferences, or requirements mentioned by user]
- [Or "(none)" if none were mentioned]

## Progress
### Done
- [x] [Completed tasks/changes]

### In Progress
- [ ] [Current work]

## Key Decisions
- **[Decision]**: [Brief rationale]

## Next Steps
1. [Ordered list of what should happen next]

## Critical Context
- [Any data, examples, or references needed to continue]
- [Or "(none)" if not applicable]

Keep each section concise. Preserve exact file paths, function names, and error messages.`;

const UPDATE_PROMPT = `The messages above are NEW conversation messages to incorporate into the existing summary.

Update the existing structured summary with new information. RULES:
- PRESERVE all existing information from the previous summary
- ADD new progress, decisions, and context from the new messages
- UPDATE the Progress section: move items from "In Progress" to "Done" when completed
- UPDATE "Next Steps" based on what was accomplished
- If something is no longer relevant, you may remove it

Previous Summary:
<previous-summary>
{PREVIOUS_SUMMARY}
</previous-summary>

` + SUMMARIZATION_PROMPT;

export type SummarizationOptions = {
    config: Config;
    providerRegistry: ProviderRegistry;
    maxTokens?: number;
};

/**
 * Get the active provider for summarization.
 */
function getActiveProvider(config: Config, registry: ProviderRegistry): ModelProvider | null {
    // Use preset-based selection
    if (config.models.presets && Object.keys(config.models.presets).length > 0) {
        const preset = resolveActivePreset(config);
        const provider = registry.get(preset.provider);
        if (provider) return provider;
    }

    // Fallback to default provider
    if (config.models.defaultProvider) {
        const provider = registry.get(config.models.defaultProvider);
        if (provider) return provider;
    }

    // Last resort: first available provider
    const all = registry.list();
    return all.length > 0 ? all[0] : null;
}

/**
 * Generate a summary of conversation messages using LLM.
 */
export async function generateSummary(
    prompt: string,
    options: SummarizationOptions,
    previousSummary?: string
): Promise<string> {
    const { config, providerRegistry } = options;

    const provider = getActiveProvider(config, providerRegistry);
    if (!provider) {
        throw new Error("No provider available for summarization");
    }

    // Build the full prompt
    const fullPrompt = previousSummary
        ? UPDATE_PROMPT.replace("{PREVIOUS_SUMMARY}", previousSummary) + "\n\nConversation to summarize:\n" + prompt
        : SUMMARIZATION_PROMPT + "\n\nConversation to summarize:\n" + prompt;

    const messages: import("../models/types.js").ModelMessage[] = [
        { role: "user", content: fullPrompt }
    ];

    // Use the provider's run method (no tools needed for summarization)
    const result = await provider.run({
        messages,
        tools: [],
        sessionKey: "__summarization__"
    });

    return result.text;
}

/**
 * Create a summarization hook for SharedSessionManager.
 */
export function createSummarizationHook(options: SummarizationOptions) {
    return async (prompt: string): Promise<string> => {
        try {
            return await generateSummary(prompt, options);
        } catch (err) {
            console.error("Summarization failed:", err);
            // Return a fallback message
            return `[Summarization failed: ${err instanceof Error ? err.message : String(err)}]`;
        }
    };
}
