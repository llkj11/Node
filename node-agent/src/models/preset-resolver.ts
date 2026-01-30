import type { Config, ModelPreset } from "../config/schema.js";

export type ResolvedPreset = {
    id: string;
    name: string;
    provider: string;
    model: string;
    fallbacks: Array<{ provider: string; model: string }>;
    maxOutputTokens?: number;
};

/**
 * Resolve the currently active preset from config.
 * Falls back to legacy defaultProvider/fallbackProviders if no presets defined.
 */
export function resolveActivePreset(config: Config): ResolvedPreset {
    const presets = config.models.presets;
    const activeId = config.models.activePreset ?? "default";

    // If presets are defined, use them
    if (presets && Object.keys(presets).length > 0) {
        const preset = presets[activeId] ?? presets[Object.keys(presets)[0]];
        if (preset) {
            return {
                id: activeId,
                name: preset.name,
                provider: preset.provider,
                model: preset.model,
                fallbacks: preset.fallbacks ?? [],
                maxOutputTokens: preset.maxOutputTokens
            };
        }
    }

    // Fallback to legacy config
    return {
        id: "legacy",
        name: "Legacy",
        provider: config.models.defaultProvider,
        model: "", // Will use provider's default model
        fallbacks: config.models.fallbackProviders.map(p => ({ provider: p, model: "" })),
    };
}

/**
 * List all available presets
 */
export function listPresets(config: Config): ResolvedPreset[] {
    const presets = config.models.presets ?? {};
    const activeId = config.models.activePreset ?? "default";

    return Object.entries(presets).map(([id, preset]) => ({
        id,
        name: preset.name,
        provider: preset.provider,
        model: preset.model,
        fallbacks: preset.fallbacks ?? [],
        maxOutputTokens: preset.maxOutputTokens,
        isActive: id === activeId
    }));
}

/**
 * Get a specific preset by ID
 */
export function getPreset(config: Config, id: string): ResolvedPreset | null {
    const preset = config.models.presets?.[id];
    if (!preset) return null;

    return {
        id,
        name: preset.name,
        provider: preset.provider,
        model: preset.model,
        fallbacks: preset.fallbacks ?? [],
        maxOutputTokens: preset.maxOutputTokens
    };
}

/**
 * Get provider order from a preset (main + fallbacks).
 * Returns provider IDs in priority order.
 */
export function getProviderOrderFromPreset(preset: ResolvedPreset): string[] {
    const order: string[] = [preset.provider];
    for (const fb of preset.fallbacks) {
        if (!order.includes(fb.provider)) {
            order.push(fb.provider);
        }
    }
    return order;
}

/**
 * Get model for a specific provider within a preset.
 * Returns the model configured for that provider, or undefined if not in preset.
 */
export function getModelForProvider(preset: ResolvedPreset, providerId: string): string | undefined {
    if (preset.provider === providerId) {
        return preset.model;
    }
    const fallback = preset.fallbacks.find(fb => fb.provider === providerId);
    return fallback?.model;
}
