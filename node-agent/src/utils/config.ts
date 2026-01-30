import path from "node:path";

export function expandHome(input: string): string {
  if (!input.startsWith("~")) return input;
  const home = process.env.HOME || process.env.USERPROFILE || "";
  if (input === "~") return home;
  if (input.startsWith("~/")) return path.join(home, input.slice(2));
  return input;
}

export function substituteEnvVars(value: string): string {
  return value.replace(/\$\{([A-Z0-9_]+)\}/gi, (_, key) => process.env[key] ?? "");
}

export function mapValues<T>(input: T): T {
  if (typeof input === "string") {
    return substituteEnvVars(input) as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => mapValues(item)) as T;
  }
  if (input && typeof input === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      result[key] = mapValues(value);
    }
    return result as T;
  }
  return input;
}

export function deepMerge<T>(base: T, override: Partial<T>): T {
  if (!override) return base;
  const output: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(override)) {
    const baseValue = output[key];
    if (Array.isArray(value)) {
      output[key] = value;
    } else if (isPlainObject(value) && isPlainObject(baseValue)) {
      output[key] = deepMerge(baseValue, value as Record<string, unknown>);
    } else if (value !== undefined) {
      output[key] = value;
    }
  }
  return output as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
