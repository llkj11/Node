export type UiSettings = {
    theme: "light" | "dark" | "system";
    sessionKey: string;
    lastActiveSessionKey: string;
    splitRatio: number;
};

const STORAGE_KEY = "node-agent-settings";

const DEFAULT_SETTINGS: UiSettings = {
    theme: "system",
    sessionKey: "default",
    lastActiveSessionKey: "default",
    splitRatio: 0.6,
};

export function loadSettings(): UiSettings {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return { ...DEFAULT_SETTINGS };
        const parsed = JSON.parse(raw);
        return { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
        return { ...DEFAULT_SETTINGS };
    }
}

export function saveSettings(settings: UiSettings): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Ignore storage errors
    }
}
