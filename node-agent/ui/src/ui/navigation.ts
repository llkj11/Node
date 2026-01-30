export const TAB_GROUPS = [
    { label: "Chat", tabs: ["chat"] },
    { label: "Control", tabs: ["sessions", "usage"] },
    { label: "Settings", tabs: ["presets", "config", "setup"] },
] as const;

export type Tab = "chat" | "sessions" | "usage" | "presets" | "config" | "setup";

const TAB_PATHS: Record<Tab, string> = {
    chat: "/chat",
    sessions: "/sessions",
    usage: "/usage",
    presets: "/presets",
    config: "/config",
    setup: "/setup",
};

const PATH_TO_TAB = new Map(
    Object.entries(TAB_PATHS).map(([tab, path]) => [path, tab as Tab]),
);

export function normalizeBasePath(basePath: string): string {
    if (!basePath) return "";
    let base = basePath.trim();
    if (!base.startsWith("/")) base = `/${base}`;
    if (base === "/") return "";
    if (base.endsWith("/")) base = base.slice(0, -1);
    return base;
}

export function normalizePath(path: string): string {
    if (!path) return "/";
    let normalized = path.trim();
    if (!normalized.startsWith("/")) normalized = `/${normalized}`;
    if (normalized.length > 1 && normalized.endsWith("/")) {
        normalized = normalized.slice(0, -1);
    }
    return normalized;
}

export function pathForTab(tab: Tab, basePath = ""): string {
    const base = normalizeBasePath(basePath);
    const path = TAB_PATHS[tab];
    return base ? `${base}${path}` : path;
}

export function tabFromPath(pathname: string, basePath = ""): Tab | null {
    const base = normalizeBasePath(basePath);
    let path = pathname || "/";
    if (base) {
        if (path === base) {
            path = "/";
        } else if (path.startsWith(`${base}/`)) {
            path = path.slice(base.length);
        }
    }
    let normalized = normalizePath(path).toLowerCase();
    if (normalized.endsWith("/index.html")) normalized = "/";
    if (normalized === "/") return "chat";
    return PATH_TO_TAB.get(normalized) ?? null;
}

export function iconForTab(tab: Tab): string {
    switch (tab) {
        case "chat":
            return "💬";
        case "sessions":
            return "📄";
        case "usage":
            return "📊";
        case "presets":
            return "🎛️";
        case "config":
            return "⚙️";
        case "setup":
            return "🧙";
        default:
            return "📁";
    }
}

export function titleForTab(tab: Tab): string {
    switch (tab) {
        case "chat":
            return "Chat";
        case "sessions":
            return "Sessions";
        case "usage":
            return "Usage";
        case "presets":
            return "Presets";
        case "config":
            return "Config";
        case "setup":
            return "Setup";
        default:
            return "Control";
    }
}

export function subtitleForTab(tab: Tab): string {
    switch (tab) {
        case "chat":
            return "Direct gateway chat for quick interventions.";
        case "sessions":
            return "View and manage active sessions.";
        case "usage":
            return "Track token usage and costs.";
        case "presets":
            return "Switch between model presets.";
        case "config":
            return "Edit configuration safely.";
        case "setup":
            return "Configure providers and sync credentials.";
        default:
            return "";
    }
}
