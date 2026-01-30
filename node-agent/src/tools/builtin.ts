import { randomUUID } from "node:crypto";
import { buildSnippet } from "../memory/index.js";
import type { Config } from "../config/schema.js";
import { appendMemory, getMemoryFile, syncWorkspaceMemory } from "../memory/workspace.js";
import type { MemoryStore } from "../memory/store.js";
import type { Scheduler } from "../cron/scheduler.js";
import type { CronStore } from "../cron/types.js";
import type { ToolRegistry } from "./registry.js";
import type { ToolDefinition, ToolResult, ToolCall } from "./types.js";

export type BuiltinToolsDeps = {
  registry: ToolRegistry;
  memoryStore: MemoryStore;
  cronStore: CronStore;
  scheduler: Scheduler;
  config: Config;
  approvals?: import("../approvals/store.js").ApprovalStore;
  authManager?: import("../models/auth-profiles.js").AuthProfileManager;
};

export function registerBuiltinTools(deps: BuiltinToolsDeps): void {
  deps.registry.register(memorySearchDef, async (call) =>
    handleMemorySearch(call, deps.memoryStore, deps.config)
  );
  deps.registry.register(memoryGetDef, async (call) => handleMemoryGet(call, deps.memoryStore, deps.config));
  deps.registry.register(memoryAppendDef, async (call) => handleMemoryAppend(call, deps.memoryStore, deps.config));
  deps.registry.register(cronScheduleDef, async (call) => handleCronSchedule(call, deps.cronStore, deps.scheduler));
  deps.registry.register(cronListDef, async (call) => ({
    id: call.id,
    name: cronListDef.name,
    output: await deps.cronStore.list()
  }));
  deps.registry.register(cronRemoveDef, async (call) => handleCronRemove(call, deps.cronStore, deps.scheduler));
  deps.registry.register(approvalsListDef, async (call) => handleApprovalsList(call, deps.approvals));
  deps.registry.register(authProfilesListDef, async (call) => handleAuthProfilesList(call, deps.authManager));
  deps.registry.register(authProfileRefreshDef, async (call) => handleAuthProfileRefresh(call, deps.authManager));
  deps.registry.register(authDeviceStartDef, async (call) => handleAuthDeviceStart(call, deps.authManager));
  deps.registry.register(authDevicePollDef, async (call) => handleAuthDevicePoll(call, deps.authManager));
  deps.registry.register(authSyncExternalDef, async (call) => handleAuthSyncExternal(call, deps.authManager));
}

const memorySearchDef: ToolDefinition = {
  name: "memory_search",
  description: "Search persistent memory index",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string" },
      limit: { type: "number" }
    },
    required: ["query"]
  }
};

async function handleMemorySearch(
  call: ToolCall,
  memoryStore: MemoryStore,
  config: Config
): Promise<ToolResult> {
  const query = String(call.input.query ?? "");
  const limit = call.input.limit ? Number(call.input.limit) : 10;
  await syncWorkspaceMemory({ config, memoryStore }).catch(() => undefined);
  const results = await memoryStore.search(query, limit);
  const output = results.map((doc) => ({
    id: doc.id,
    score: doc.score,
    source: doc.metadata?.source,
    path: doc.metadata?.path,
    lineStart: doc.metadata?.lineStart,
    lineEnd: doc.metadata?.lineEnd,
    metadata: doc.metadata ?? {},
    snippet: buildSnippet(doc.content, query)
  }));
  return { id: call.id, name: call.name, output };
}

const memoryGetDef: ToolDefinition = {
  name: "memory_get",
  description: "Read a workspace memory Markdown file",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string" },
      startLine: { type: "number" },
      limit: { type: "number" }
    },
    required: ["path"]
  }
};

async function handleMemoryGet(
  call: ToolCall,
  memoryStore: MemoryStore,
  config: Config
): Promise<ToolResult> {
  try {
    const path = String(call.input.path ?? "");
    const startLine = call.input.startLine ? Number(call.input.startLine) : undefined;
    const limit = call.input.limit ? Number(call.input.limit) : undefined;
    const output = getMemoryFile({ config, path, startLine, limit });
    return { id: call.id, name: call.name, output };
  } catch (err) {
    return {
      id: call.id,
      name: call.name,
      output: { error: err instanceof Error ? err.message : String(err) },
      isError: true
    };
  }
}

const memoryAppendDef: ToolDefinition = {
  name: "memory_append",
  description: "Append to a workspace memory file (daily or MEMORY.md)",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string" },
      content: { type: "string" }
    },
    required: ["content"]
  }
};

async function handleMemoryAppend(
  call: ToolCall,
  memoryStore: MemoryStore,
  config: Config
): Promise<ToolResult> {
  try {
    const path = call.input.path ? String(call.input.path) : undefined;
    const content = String(call.input.content ?? "");
    const output = appendMemory({ config, path, content });
    await syncWorkspaceMemory({ config, memoryStore }).catch(() => undefined);
    return { id: call.id, name: call.name, output };
  } catch (err) {
    return {
      id: call.id,
      name: call.name,
      output: { error: err instanceof Error ? err.message : String(err) },
      isError: true
    };
  }
}

const cronScheduleDef: ToolDefinition = {
  name: "cron_schedule",
  description: "Schedule a cron job",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string" },
      schedule: { type: "string" },
      payload: { type: "object" }
    },
    required: ["schedule"]
  }
};

async function handleCronSchedule(
  call: ToolCall,
  cronStore: CronStore,
  scheduler: Scheduler
): Promise<ToolResult> {
  const id = call.input.id ? String(call.input.id) : randomUUID();
  const schedule = String(call.input.schedule ?? "");
  const payload = (call.input.payload as Record<string, unknown>) || {};
  const job = { id, schedule, payload };
  await cronStore.upsert(job);
  await scheduler.add(job);
  return { id: call.id, name: call.name, output: job };
}

const cronListDef: ToolDefinition = {
  name: "cron_list",
  description: "List scheduled cron jobs",
  parameters: {
    type: "object",
    properties: {}
  }
};

const cronRemoveDef: ToolDefinition = {
  name: "cron_remove",
  description: "Remove a scheduled cron job",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string" }
    },
    required: ["id"]
  }
};

async function handleCronRemove(
  call: ToolCall,
  cronStore: CronStore,
  scheduler: Scheduler
): Promise<ToolResult> {
  const id = String(call.input.id ?? "");
  await cronStore.remove(id);
  await scheduler.remove(id);
  return { id: call.id, name: call.name, output: { removed: id } };
}

const approvalsListDef: ToolDefinition = {
  name: "approvals_list",
  description: "List pending tool approvals",
  parameters: {
    type: "object",
    properties: {}
  }
};

async function handleApprovalsList(
  call: ToolCall,
  approvals?: import("../approvals/store.js").ApprovalStore
): Promise<ToolResult> {
  const output = approvals ? approvals.list("pending") : [];
  return { id: call.id, name: call.name, output };
}

const authProfilesListDef: ToolDefinition = {
  name: "auth_profiles_list",
  description: "List configured auth profiles",
  parameters: {
    type: "object",
    properties: {}
  }
};

async function handleAuthProfilesList(
  call: ToolCall,
  authManager?: import("../models/auth-profiles.js").AuthProfileManager
): Promise<ToolResult> {
  const output = authManager ? authManager.listProfiles() : [];
  return { id: call.id, name: call.name, output };
}

const authProfileRefreshDef: ToolDefinition = {
  name: "auth_profile_refresh",
  description: "Force refresh for a token-based auth profile",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string" }
    },
    required: ["id"]
  }
};

async function handleAuthProfileRefresh(
  call: ToolCall,
  authManager?: import("../models/auth-profiles.js").AuthProfileManager
): Promise<ToolResult> {
  const id = String(call.input.id ?? "");
  if (!authManager) {
    return { id: call.id, name: call.name, output: { ok: false, error: "auth_manager_missing" }, isError: true };
  }
  const ok = await authManager.forceRefresh(id);
  return { id: call.id, name: call.name, output: { ok } };
}

const authDeviceStartDef: ToolDefinition = {
  name: "auth_device_start",
  description: "Start OAuth device code flow for a profile",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string" }
    },
    required: ["id"]
  }
};

async function handleAuthDeviceStart(
  call: ToolCall,
  authManager?: import("../models/auth-profiles.js").AuthProfileManager
): Promise<ToolResult> {
  const id = String(call.input.id ?? "");
  if (!authManager) {
    return { id: call.id, name: call.name, output: { ok: false, error: "auth_manager_missing" }, isError: true };
  }
  const result = await authManager.startDeviceFlow(id);
  if (!result) {
    return { id: call.id, name: call.name, output: { ok: false }, isError: true };
  }
  return { id: call.id, name: call.name, output: { ok: true, ...result } };
}

const authDevicePollDef: ToolDefinition = {
  name: "auth_device_poll",
  description: "Poll OAuth device code flow for a profile",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string" }
    },
    required: ["id"]
  }
};

async function handleAuthDevicePoll(
  call: ToolCall,
  authManager?: import("../models/auth-profiles.js").AuthProfileManager
): Promise<ToolResult> {
  const id = String(call.input.id ?? "");
  if (!authManager) {
    return { id: call.id, name: call.name, output: { ok: false, error: "auth_manager_missing" }, isError: true };
  }
  const result = await authManager.pollDeviceFlow(id);
  return { id: call.id, name: call.name, output: { ok: true, ...result } };
}

const authSyncExternalDef: ToolDefinition = {
  name: "auth_sync_external",
  description: "Sync OAuth credentials from external CLIs (Claude, Codex, gcloud)",
  parameters: {
    type: "object",
    properties: {}
  }
};

async function handleAuthSyncExternal(
  call: ToolCall,
  authManager?: import("../models/auth-profiles.js").AuthProfileManager
): Promise<ToolResult> {
  if (!authManager) {
    return { id: call.id, name: call.name, output: { ok: false, error: "auth_manager_missing" }, isError: true };
  }
  const result = await authManager.syncExternalCredentials();
  return { id: call.id, name: call.name, output: { ok: true, ...result } };
}
