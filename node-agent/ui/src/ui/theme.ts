export type ResolvedTheme = "light" | "dark";
export type ThemeMode = "light" | "dark" | "system";

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
    if (mode === "light" || mode === "dark") return mode;
    if (typeof window !== "undefined" && window.matchMedia) {
        return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return "dark";
}

export function applyTheme(theme: ResolvedTheme): void {
    document.documentElement.setAttribute("data-theme", theme);
}
