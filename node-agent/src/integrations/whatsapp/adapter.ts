import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import qrcode from "qrcode-terminal";
import makeWASocket, { DisconnectReason, useMultiFileAuthState } from "@whiskeysockets/baileys";
import type { Integration } from "../index.js";
import type { AgentRunContext } from "../../agents/run.js";
import { runAgentTurn } from "../../agents/run.js";
import type { Config } from "../../config/schema.js";
import type { Logger } from "../../logging/logger.js";
import { saveSessionToMemory } from "../../memory/session-memory.js";

export type WhatsAppIntegrationOptions = {
  config: Config;
  runContext: AgentRunContext;
  logger: Logger;
};

export function createWhatsAppIntegration(options: WhatsAppIntegrationOptions): Integration {
  let stopping = false;
  let socket: ReturnType<typeof makeWASocket> | null = null;

  return {
    async start() {
      stopping = false;
      await startSocket();
    },
    async stop() {
      stopping = true;
      if (socket) {
        socket.end?.(undefined);
        socket.ws?.close?.();
        socket = null;
      }
    }
  };

  async function startSocket(): Promise<void> {
    const authDir = options.config.integrations.whatsapp.authDir;
    const sessionsFile = options.config.integrations.whatsapp.sessionsFile;
    ensureDir(authDir);
    ensureDir(path.dirname(sessionsFile));

    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    const sock = makeWASocket({
      auth: state,
      logger: {
        level: "silent",
        trace: () => undefined,
        debug: () => undefined,
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
        fatal: () => undefined,
        child: () => ({
          level: "silent",
          trace: () => undefined,
          debug: () => undefined,
          info: () => undefined,
          warn: () => undefined,
          error: () => undefined,
          fatal: () => undefined,
          child: () => undefined as any
        })
      } as any
    });
    socket = sock;

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        options.logger.info("[whatsapp] scan QR to link device");
        qrcode.generate(qr, { small: true });
      }
      if (connection === "close") {
        const shouldReconnect =
          (lastDisconnect?.error as any)?.output?.statusCode !== DisconnectReason.loggedOut && !stopping;
        options.logger.warn("[whatsapp] connection closed", { shouldReconnect });
        if (shouldReconnect) {
          startSocket().catch((err) => options.logger.error("[whatsapp] restart failed", { err }));
        }
      }
      if (connection === "open") {
        options.logger.info("[whatsapp] connected");
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify") return;
      for (const msg of messages) {
        const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text;
        if (!text) continue;

        const chatId = msg.key.remoteJid ?? "";
        const isFromMe = msg.key.fromMe;
        if (options.config.integrations.whatsapp.selfOnly && !isFromMe) continue;

        if (isCommand(text, "/new")) {
          const sessions = loadSessions(sessionsFile);
          const sessionKey = sessions[chatId];
          if (sessionKey) {
            const sessionStore = options.runContext.runtime.sessionStore;
            const sessionPath = sessionStore?.resolvePath(sessionKey);
            if (sessionPath) {
              saveSessionToMemory({
                config: options.config,
                sessionFile: sessionPath,
                slug: chatId
              });
            }
          }
          delete sessions[chatId];
          saveSessions(sessionsFile, sessions);
          await sock.sendMessage(chatId, { text: "Session reset." });
          continue;
        }

        const sessions = loadSessions(sessionsFile);
        const sessionKey = sessions[chatId] ?? `whatsapp:${sanitizeKey(chatId)}:${randomUUID()}`;
        sessions[chatId] = sessionKey;
        saveSessions(sessionsFile, sessions);

        try {
          await sock.sendPresenceUpdate("composing", chatId).catch(() => undefined);
          const result = await runAgentTurn(
            options.runContext,
            [{ role: "user", content: text }],
            { sessionKey }
          );
          const response = result.response;
          if (response) {
            const parts = parseMediaTags(response);
            for (const part of parts) {
              await sendMessagePart(sock, chatId, part);
            }
          }
          await sock.sendPresenceUpdate("available", chatId).catch(() => undefined);
        } catch (err) {
          options.logger.error("[whatsapp] run failed", { err });
          await sock.sendMessage(chatId, { text: `Error: ${err instanceof Error ? err.message : String(err)}` });
        }
      }
    });
  }
}

type SessionMap = Record<string, string>;

function loadSessions(filePath: string): SessionMap {
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as SessionMap;
  } catch {
    return {};
  }
}

function saveSessions(filePath: string, sessions: SessionMap): void {
  fs.writeFileSync(filePath, JSON.stringify(sessions, null, 2));
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function sanitizeKey(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]+/g, "_");
}

function isCommand(text: string, cmd: string): boolean {
  return text.trim().toLowerCase() === cmd;
}

type MessagePart =
  | { type: "text"; content: string }
  | { type: "image"; path: string }
  | { type: "audio"; path: string }
  | { type: "file"; path: string };

function parseMediaTags(text: string): MessagePart[] {
  const parts: MessagePart[] = [];
  const mediaRegex = /\[(IMAGE|AUDIO|FILE):([^\]]+)\]/g;
  let lastIndex = 0;
  let match;

  while ((match = mediaRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const textBefore = text.slice(lastIndex, match.index).trim();
      if (textBefore) parts.push({ type: "text", content: textBefore });
    }
    parts.push({ type: match[1].toLowerCase() as "image" | "audio" | "file", path: match[2].trim() });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    const remaining = text.slice(lastIndex).trim();
    if (remaining) parts.push({ type: "text", content: remaining });
  }

  if (parts.length === 0 && text.trim()) {
    parts.push({ type: "text", content: text.trim() });
  }

  return parts;
}

async function sendMessagePart(
  sock: ReturnType<typeof makeWASocket>,
  chatId: string,
  part: MessagePart
): Promise<void> {
  if (part.type === "text") {
    const maxLength = 4000;
    for (let i = 0; i < part.content.length; i += maxLength) {
      await sock.sendMessage(chatId, { text: part.content.substring(i, i + maxLength) });
    }
    return;
  }
  if (!fs.existsSync(part.path)) {
    await sock.sendMessage(chatId, { text: `[File not found: ${part.path}]` });
    return;
  }
  if (part.type === "image") {
    await sock.sendMessage(chatId, { image: { url: part.path } });
  } else if (part.type === "audio") {
    await sock.sendMessage(chatId, { audio: { url: part.path }, mimetype: "audio/mpeg" });
  } else if (part.type === "file") {
    await sock.sendMessage(chatId, { document: { url: part.path }, fileName: path.basename(part.path), mimetype: "application/octet-stream" });
  }
}
