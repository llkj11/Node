import type { ToolDefinition, ToolSchema } from "./types.js";

export function normalizeToolDefinitions(provider: string, defs: ToolDefinition[]): ToolDefinition[] {
  return defs.map((tool) => ({
    ...tool,
    parameters: normalizeToolSchema(provider, tool.parameters)
  }));
}

export function normalizeToolSchema(provider: string, schema: unknown): ToolSchema {
  const normalized = normalizeObjectSchema(schema);
  if (provider === "google" || provider === "gemini") {
    return normalizeGeminiSchema(normalized);
  }
  return normalized;
}

function normalizeObjectSchema(schema: unknown): ToolSchema {
  if (!schema || typeof schema !== "object") {
    return { type: "object", properties: {} };
  }

  const base = schema as Record<string, unknown>;
  const properties = normalizeProperties(base.properties);
  const required = normalizeRequired(base.required, properties);

  const normalized: Record<string, unknown> = { ...base };
  normalized.type = "object";
  normalized.properties = properties;
  if (required && required.length > 0) {
    normalized.required = required;
  } else {
    delete normalized.required;
  }

  return normalized as ToolSchema;
}

function normalizeProperties(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const props = value as Record<string, unknown>;
  const normalized: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(props)) {
    if (schema === undefined) continue;
    normalized[key] = schema;
  }
  return normalized;
}

function normalizeRequired(value: unknown, properties: Record<string, unknown>): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const allowed = new Set(Object.keys(properties));
  const required = value.filter((entry) => typeof entry === "string" && allowed.has(entry));
  return required.length > 0 ? required : undefined;
}

function normalizeGeminiSchema(schema: ToolSchema): ToolSchema {
  return convertIntegerToNumber(schema) as ToolSchema;
}

function convertIntegerToNumber(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((entry) => convertIntegerToNumber(entry));
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(obj)) {
    if (key === "type" && entry === "integer") {
      out[key] = "number";
    } else {
      out[key] = convertIntegerToNumber(entry);
    }
  }
  return out;
}
