import http from "node:http";
import path from "node:path";
import { WebSocketServer } from "ws";
import type { Config } from "../config/schema.js";
import type { AgentRunContext } from "../agents/run.js";
import { runAgentTurn } from "../agents/run.js";
import type { StreamEvent } from "../models/types.js";
import { createToolRunner } from "../tools/runner.js";
import { createOnboardingWizard } from "./onboarding.js";
import { buildConfigSchema } from "./config-schema.js";
import { renderPortal } from "./portal.js";
import { handleControlUiHttpRequest } from "./control-ui.js";
import { readConfigFile, writeConfigFile } from "./config-store.js";
import { getAllSessionUsages, getSessionUsage, getTotalUsage } from "../models/session-usage.js";
import { resolveActivePreset, listPresets, getPreset } from "../models/preset-resolver.js";
import { createSessionStore } from "../sessions/store.js";
import { createSharedSessionManager, SHARED_SESSION_KEY, type SharedSessionManager } from "../sessions/shared-session.js";
import { createSummarizationHook } from "../sessions/summarization.js";

export type GatewayServer = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

export type GatewayOptions = {
  config: Config;
  runContext: AgentRunContext;
};

export function createGatewayServer(options: GatewayOptions): GatewayServer {
  let server: http.Server | null = null;
  let wss: WebSocketServer | null = null;

  return {
    async start() {
      if (!options.config.gateway.enabled) return;
      if (server) return;
      const toolRunner = createToolRunner(
        options.runContext.toolRegistry,
        options.runContext.toolPolicy,
        options.runContext.approvals,
        options.runContext.audit,
        options.runContext.config.sandbox
      );
      const wizard = createOnboardingWizard({
        config: options.config,
        authManager: options.runContext.authManager
      });

      // Create shared session manager for single-session mode
      const sessionsDir = options.config.sessions.dir ||
        path.join(options.config.dataDir.replace("~", process.env.HOME || ""), "sessions");
      const sessionStore = createSessionStore({ sessionsDir });
      const compactionConfig = options.config.sessions.compaction;

      let sharedSession: SharedSessionManager | null = null;
      if (options.config.sessions.sharedSession) {
        sharedSession = createSharedSessionManager({
          store: sessionStore,
          maxTokens: compactionConfig?.maxTokens ?? 100000,
          keepLastMessages: compactionConfig?.keepLastMessages ?? 30,
          onSummarize: compactionConfig?.useSummarization
            ? createSummarizationHook({
              config: options.config,
              providerRegistry: options.runContext.providerRegistry
            })
            : undefined,
          onCompactionStart: () => {
            console.log("[Session] Starting compaction...");
          },
          onCompactionComplete: (dropped) => {
            console.log(`[Session] Compaction complete, dropped ${dropped} messages`);
          }
        });
      }

      server = http.createServer(async (req, res) => {
        if (!req.url) {
          res.writeHead(400).end();
          return;
        }
        if (!isAuthorized(options.config, req)) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "unauthorized" }));
          return;
        }
        const url = new URL(req.url, `http://${options.config.gateway.host}`);

        // Serve built control-ui at /ui
        if (url.pathname === "/ui" || url.pathname.startsWith("/ui/")) {
          if (handleControlUiHttpRequest(req, res, { basePath: "/ui" })) {
            return;
          }
        }

        if (url.pathname === "/" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(renderPortal());
          return;
        }
        if (url.pathname === "/portal" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(renderPortal());
          return;
        }
        if (url.pathname === "/wizard/start" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = body ? (JSON.parse(body) as { mode?: "local" | "remote"; workspace?: string }) : {};
            const response = await wizard.start(payload);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(response));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/wizard/next" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as {
              sessionId: string;
              answer?: { stepId?: string; value?: unknown };
            };
            const response = await wizard.next(payload);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(response));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/wizard/status" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { sessionId: string };
            const response = wizard.status(payload);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(response));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/wizard/cancel" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { sessionId: string };
            const response = wizard.cancel(payload);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(response));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/config/schema" && req.method === "GET") {
          const response = buildConfigSchema();
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(response));
          return;
        }
        if (url.pathname === "/config" && req.method === "GET") {
          const response = readConfigFile(options.config);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(response));
          return;
        }
        if (url.pathname === "/config" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { config?: Record<string, unknown> };
            const next = payload.config ?? {};
            const result = writeConfigFile(options.config, next);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(result));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (req.url === "/health") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        if (url.pathname === "/status" && req.method === "GET") {
          const sessions = (await options.runContext.runtime.sessionStore?.list()) ?? [];
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              ok: true,
              uptime: process.uptime(),
              providers: options.runContext.providerRegistry.list().map((provider) => provider.name),
              tools: options.runContext.toolRegistry.list().map((tool) => tool.name),
              sessions: sessions.length
            })
          );
          return;
        }
        if (url.pathname === "/tools" && req.method === "GET") {
          const tools = options.runContext.toolRegistry.list().map((tool) => ({
            name: tool.name,
            description: tool.description ?? "",
            parameters: tool.parameters
          }));
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tools }));
          return;
        }
        if (url.pathname === "/sessions" && req.method === "GET") {
          const sessions = (await options.runContext.runtime.sessionStore?.list()) ?? [];
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ sessions }));
          return;
        }
        if (url.pathname === "/usage" && req.method === "GET") {
          const sessionKey = url.searchParams.get("session");
          if (sessionKey) {
            const usage = getSessionUsage(sessionKey);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(usage ? {
              session: sessionKey,
              requests: usage.requests,
              totalInput: usage.totalInput,
              totalOutput: usage.totalOutput,
              totalCacheRead: usage.totalCacheRead,
              totalCacheWrite: usage.totalCacheWrite,
              models: Object.fromEntries(usage.models),
              startedAt: usage.startedAt,
              lastRequestAt: usage.lastRequestAt
            } : { session: sessionKey, error: "not_found" }));
          } else {
            const sessions = getAllSessionUsages().map(s => ({
              sessionKey: s.sessionKey,
              requests: s.requests,
              totalInput: s.totalInput,
              totalOutput: s.totalOutput
            }));
            const total = getTotalUsage();
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ sessions, total }));
          }
          return;
        }
        // Preset endpoints
        if (url.pathname === "/presets" && req.method === "GET") {
          const presets = listPresets(options.config);
          const active = resolveActivePreset(options.config);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            presets: presets.map(p => ({
              ...p,
              isActive: p.id === active.id
            })),
            activePreset: active.id
          }));
          return;
        }
        if (url.pathname === "/presets/active" && req.method === "GET") {
          const active = resolveActivePreset(options.config);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(active));
          return;
        }
        if (url.pathname === "/presets/active" && req.method === "PUT") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { preset: string };
            const preset = getPreset(options.config, payload.preset);
            if (!preset) {
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "preset_not_found", preset: payload.preset }));
              return;
            }
            // Update active preset in config file
            const fileData = readConfigFile(options.config);
            const updated = {
              ...(fileData.config ?? {}),
              models: {
                ...((fileData.config as any)?.models ?? {}),
                activePreset: payload.preset
              }
            };
            writeConfigFile(options.config, updated);
            options.config.models.activePreset = payload.preset;
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, activePreset: payload.preset, preset }));
          } catch (err) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "invalid_request" }));
          }
          return;
        }
        if (url.pathname.startsWith("/presets/") && req.method === "GET") {
          const presetId = url.pathname.slice("/presets/".length);
          if (presetId && presetId !== "active") {
            const preset = getPreset(options.config, presetId);
            if (preset) {
              const active = resolveActivePreset(options.config);
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ...preset, isActive: preset.id === active.id }));
            } else {
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "not_found" }));
            }
            return;
          }
        }
        if (url.pathname.startsWith("/presets/") && req.method === "PUT") {
          const presetId = url.pathname.slice("/presets/".length);
          if (presetId && presetId !== "active") {
            const body = await readBody(req);
            try {
              const payload = JSON.parse(body) as {
                name?: string;
                provider?: string;
                model?: string;
                fallbacks?: Array<{ provider: string; model: string }>;
                maxOutputTokens?: number;
              };
              const existing = options.config.models.presets?.[presetId];
              const newPreset = {
                name: payload.name ?? existing?.name ?? presetId,
                provider: payload.provider ?? existing?.provider ?? "anthropic",
                model: payload.model ?? existing?.model ?? "",
                fallbacks: payload.fallbacks ?? existing?.fallbacks ?? [],
                ...(payload.maxOutputTokens ? { maxOutputTokens: payload.maxOutputTokens } : {})
              };
              // Update file
              const fileData = readConfigFile(options.config);
              const updated = {
                ...(fileData.config ?? {}),
                models: {
                  ...((fileData.config as any)?.models ?? {}),
                  presets: {
                    ...((fileData.config as any)?.models?.presets ?? {}),
                    [presetId]: newPreset
                  }
                }
              };
              writeConfigFile(options.config, updated);
              // Update runtime config
              if (!options.config.models.presets) {
                options.config.models.presets = {};
              }
              options.config.models.presets[presetId] = newPreset;
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: true, preset: newPreset }));
            } catch (err) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "invalid_request" }));
            }
            return;
          }
        }
        if (url.pathname === "/tools/invoke" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { name: string; input?: Record<string, unknown> };
            const result = await toolRunner.execute({
              id: `tool_${Date.now()}`,
              name: payload.name,
              input: payload.input ?? {}
            });
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(result));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/approvals" && req.method === "GET") {
          const approvals = options.runContext.approvals?.list("pending") ?? [];
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ approvals }));
          return;
        }
        if (url.pathname === "/approvals/approve" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { id: string };
            const approval = options.runContext.approvals?.get(payload.id);
            if (!approval) {
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "approval_not_found" }));
              return;
            }
            const result = await toolRunner.execute(
              {
                id: `tool_${Date.now()}`,
                name: approval.toolName,
                input: approval.input
              },
              { forceAllow: true }
            );
            options.runContext.approvals?.approve(payload.id);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ approval, result }));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/approvals/deny" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { id: string; reason?: string };
            const approval = options.runContext.approvals?.deny(payload.id, payload.reason);
            if (!approval) {
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "approval_not_found" }));
              return;
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ approval }));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/sessions/repair" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { sessionKey: string };
            const sessionStore = options.runContext.runtime.sessionStore;
            await sessionStore?.repair(payload.sessionKey);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/sessions/compact" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as { sessionKey: string; keepLast?: number };
            const sessionStore = options.runContext.runtime.sessionStore;
            await sessionStore?.compact(payload.sessionKey, payload.keepLast);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        // Shared session stats
        if (url.pathname === "/session/stats" && req.method === "GET") {
          try {
            if (sharedSession) {
              const stats = await sharedSession.getStats();
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({
                enabled: true,
                sessionKey: SHARED_SESSION_KEY,
                ...stats
              }));
            } else {
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ enabled: false }));
            }
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        // Force compact shared session
        if (url.pathname === "/session/compact" && req.method === "POST") {
          try {
            if (sharedSession) {
              await sharedSession.forceCompact();
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: true }));
            } else {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "Shared session not enabled" }));
            }
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        if (url.pathname === "/chat" && req.method === "POST") {
          const body = await readBody(req);
          try {
            const payload = JSON.parse(body) as {
              messages: Array<{ role: "system" | "user" | "assistant" | "tool"; content: string }>;
              sessionKey?: string;
              workspaceDir?: string;
            };

            // Use shared session if enabled
            const effectiveSessionKey = sharedSession
              ? SHARED_SESSION_KEY
              : (payload.sessionKey || "default");

            // Append user message to shared session
            if (sharedSession && payload.messages.length > 0) {
              const lastMsg = payload.messages[payload.messages.length - 1];
              if (lastMsg.role === "user") {
                await sharedSession.append({
                  role: "user",
                  content: lastMsg.content,
                  timestamp: Date.now()
                });
              }
            }

            // Load session history and combine with incoming messages
            let contextMessages = payload.messages;
            if (sharedSession) {
              const history = await sharedSession.getMessages();
              // Use history as context, but don't duplicate the last user message
              if (history.length > 0) {
                contextMessages = [
                  ...history.slice(0, -1), // History minus last (which is the one we just added)
                  ...payload.messages
                ];
              }
            }

            const result = await runAgentTurn(options.runContext, contextMessages, {
              sessionKey: effectiveSessionKey,
              workspaceDir: payload.workspaceDir
            });

            // Append assistant response to shared session
            if (sharedSession && result.response) {
              await sharedSession.append({
                role: "assistant",
                content: result.response,
                timestamp: Date.now()
              });
            }

            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(result));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
          return;
        }
        res.writeHead(404).end();
      });

      wss = new WebSocketServer({ noServer: true });
      wss.on("connection", (socket) => {
        socket.on("message", async (raw) => {
          try {
            const payload = JSON.parse(String(raw)) as {
              messages: Array<{ role: "system" | "user" | "assistant" | "tool"; content: string }>;
              sessionKey?: string;
              workspaceDir?: string;
            };

            // Use shared session if enabled
            const effectiveSessionKey = sharedSession
              ? SHARED_SESSION_KEY
              : (payload.sessionKey || "default");

            // Append user message to shared session
            if (sharedSession && payload.messages.length > 0) {
              const lastMsg = payload.messages[payload.messages.length - 1];
              if (lastMsg.role === "user") {
                await sharedSession.append({
                  role: "user",
                  content: lastMsg.content,
                  timestamp: Date.now()
                });
              }
            }

            // Load session history and combine with incoming messages
            let contextMessages = payload.messages;
            if (sharedSession) {
              const history = await sharedSession.getMessages();
              if (history.length > 0) {
                contextMessages = [
                  ...history.slice(0, -1),
                  ...payload.messages
                ];
              }
            }

            const stream = (event: StreamEvent) => {
              socket.send(JSON.stringify({ type: "stream", event }));
            };
            const result = await runAgentTurn(options.runContext, contextMessages, {
              sessionKey: effectiveSessionKey,
              workspaceDir: payload.workspaceDir,
              onStream: stream
            });

            // Append assistant response to shared session
            if (sharedSession && result.response) {
              await sharedSession.append({
                role: "assistant",
                content: result.response,
                timestamp: Date.now()
              });
            }

            socket.send(JSON.stringify({ type: "done", result }));
          } catch (err) {
            socket.send(
              JSON.stringify({ type: "error", error: err instanceof Error ? err.message : String(err) })
            );
          }
        });
      });

      server.on("upgrade", (req, socket, head) => {
        if (!req.url) {
          socket.destroy();
          return;
        }
        if (!isAuthorized(options.config, req)) {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }
        const url = new URL(req.url, `http://${options.config.gateway.host}`);
        if (url.pathname !== "/chat/stream") {
          socket.destroy();
          return;
        }
        wss?.handleUpgrade(req, socket, head, (ws) => {
          wss?.emit("connection", ws, req);
        });
      });

      await new Promise<void>((resolve) => {
        server?.listen(options.config.gateway.port, options.config.gateway.host, () => resolve());
      });
    },
    async stop() {
      if (!server) return;
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      if (wss) {
        wss.close();
        wss = null;
      }
      server = null;
    }
  };
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function isAuthorized(config: Config, req: http.IncomingMessage): boolean {
  if (config.gateway.auth.mode !== "token") return true;
  const token = config.gateway.auth.token?.trim();
  if (!token) return false;
  const header = req.headers.authorization ?? "";
  if (header.startsWith("Bearer ")) {
    return header.slice("Bearer ".length) === token;
  }
  const custom = req.headers["x-node-agent-token"];
  if (typeof custom === "string" && custom === token) return true;
  if (Array.isArray(custom) && custom.includes(token)) return true;
  try {
    if (req.url) {
      const url = new URL(req.url, `http://${config.gateway.host}`);
      if (url.searchParams.get("token") === token) return true;
    }
  } catch {
    return false;
  }
  return false;
}
