const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const qrcode = require('qrcode-terminal');
const { execSync } = require('child_process');
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');

// Prevent crashes from unhandled promise rejections
process.on('unhandledRejection', (err) => {
  console.error('[Unhandled Rejection]', err.message || err);
});

process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]', err.message || err);
});

const SESSIONS_FILE = path.join(__dirname, 'sessions.json');
const STATS_FILE = path.join(__dirname, 'stats.json');
const AUTH_DIR = path.join(__dirname, 'auth');
const HOME_DIR = process.env.HOME || '/home/kj';

// Isolated Claude config directory for WhatsApp bot
const CLAUDE_CONFIG_DIR = path.join(__dirname, '.claude');

// Ensure the Claude config directory exists
if (!fs.existsSync(CLAUDE_CONFIG_DIR)) {
  fs.mkdirSync(CLAUDE_CONFIG_DIR, { recursive: true });
}

// Load or initialize session mappings (WhatsApp chat -> Claude session ID)
function loadSessions() {
  if (fs.existsSync(SESSIONS_FILE)) {
    return JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
  }
  return {};
}

function saveSessions(sessions) {
  fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions, null, 2));
}

// Load or initialize usage stats
function loadStats() {
  if (fs.existsSync(STATS_FILE)) {
    return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
  }
  return {
    sessions: {}, // Per-session stats
    daily: {},    // Daily aggregates
  };
}

function saveStats(stats) {
  fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2));
}

function getToday() {
  return new Date().toISOString().split('T')[0];
}

function getWeekDates() {
  const dates = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    dates.push(d.toISOString().split('T')[0]);
  }
  return dates;
}

function updateStats(sessionId, usage) {
  const stats = loadStats();
  const today = getToday();

  // Update session stats
  if (!stats.sessions[sessionId]) {
    stats.sessions[sessionId] = {
      totalCost: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      contextWindow: 200000,
      lastInputTokens: 0,
      turns: 0,
    };
  }

  const session = stats.sessions[sessionId];
  session.totalCost += usage.cost || 0;
  session.totalInputTokens += usage.inputTokens || 0;
  session.totalOutputTokens += usage.outputTokens || 0;
  session.lastInputTokens = usage.inputTokens || 0;
  session.contextWindow = usage.contextWindow || 200000;
  session.turns += 1;

  // Update daily stats
  if (!stats.daily[today]) {
    stats.daily[today] = { cost: 0, inputTokens: 0, outputTokens: 0, requests: 0 };
  }
  stats.daily[today].cost += usage.cost || 0;
  stats.daily[today].inputTokens += usage.inputTokens || 0;
  stats.daily[today].outputTokens += usage.outputTokens || 0;
  stats.daily[today].requests += 1;

  saveStats(stats);
  return session;
}

function getSessionStats(sessionId) {
  const stats = loadStats();
  return stats.sessions[sessionId] || null;
}

function getWeeklyStats() {
  const stats = loadStats();
  const weekDates = getWeekDates();
  let totalCost = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalRequests = 0;

  for (const date of weekDates) {
    if (stats.daily[date]) {
      totalCost += stats.daily[date].cost;
      totalInputTokens += stats.daily[date].inputTokens;
      totalOutputTokens += stats.daily[date].outputTokens;
      totalRequests += stats.daily[date].requests;
    }
  }

  return { totalCost, totalInputTokens, totalOutputTokens, totalRequests };
}

// Parse media tags from response: [IMAGE:path], [AUDIO:path], [FILE:path]
function parseMediaTags(text) {
  const parts = [];
  const mediaRegex = /\[(IMAGE|AUDIO|FILE):([^\]]+)\]/g;
  let lastIndex = 0;
  let match;

  while ((match = mediaRegex.exec(text)) !== null) {
    // Add text before this match
    if (match.index > lastIndex) {
      const textBefore = text.slice(lastIndex, match.index).trim();
      if (textBefore) {
        parts.push({ type: 'text', content: textBefore });
      }
    }

    // Add media item
    parts.push({
      type: match[1].toLowerCase(), // 'image', 'audio', or 'file'
      path: match[2].trim(),
    });

    lastIndex = match.index + match[0].length;
  }

  // Add remaining text
  if (lastIndex < text.length) {
    const remaining = text.slice(lastIndex).trim();
    if (remaining) {
      parts.push({ type: 'text', content: remaining });
    }
  }

  // If no media found, return original as single text part
  if (parts.length === 0 && text.trim()) {
    parts.push({ type: 'text', content: text.trim() });
  }

  return parts;
}

// Send a message part (text or media) via WhatsApp
async function sendMessagePart(sock, chatId, part) {
  try {
    if (part.type === 'text') {
      // Split long text messages
      const maxLength = 4000;
      for (let i = 0; i < part.content.length; i += maxLength) {
        await sock.sendMessage(chatId, { text: part.content.substring(i, i + maxLength) });
      }
    } else if (part.type === 'image') {
      if (fs.existsSync(part.path)) {
        await sock.sendMessage(chatId, {
          image: { url: part.path },
        });
        console.log(`[WhatsApp] Sent image: ${part.path}`);
      } else {
        await sock.sendMessage(chatId, { text: `[Image not found: ${part.path}]` });
      }
    } else if (part.type === 'audio') {
      if (fs.existsSync(part.path)) {
        await sock.sendMessage(chatId, {
          audio: { url: part.path },
          mimetype: 'audio/mpeg',
        });
        console.log(`[WhatsApp] Sent audio: ${part.path}`);
      } else {
        await sock.sendMessage(chatId, { text: `[Audio not found: ${part.path}]` });
      }
    } else if (part.type === 'file') {
      if (fs.existsSync(part.path)) {
        await sock.sendMessage(chatId, {
          document: { url: part.path },
          fileName: path.basename(part.path),
        });
        console.log(`[WhatsApp] Sent file: ${part.path}`);
      } else {
        await sock.sendMessage(chatId, { text: `[File not found: ${part.path}]` });
      }
    }
  } catch (err) {
    console.error(`[WhatsApp] Error sending ${part.type}:`, err.message);
    // Don't try to send error message - connection may be closed
  }
}

// Run Claude Code CLI and get response
function runClaude(message, sessionId = null) {
  // Generate new session ID if none exists
  const effectiveSessionId = sessionId || randomUUID();

  // Build command - escape message for shell
  const escapedMessage = message.replace(/'/g, "'\\''");

  // Base args: run from home, allow access to root filesystem, JSON output for stats
  const baseArgs = `--print --output-format json --dangerously-skip-permissions --add-dir /`;

  let cmd;
  if (sessionId) {
    cmd = `claude ${baseArgs} --resume '${sessionId}' '${escapedMessage}'`;
  } else {
    cmd = `claude ${baseArgs} --session-id '${effectiveSessionId}' '${escapedMessage}'`;
  }

  console.log(`[Claude] Session: ${effectiveSessionId}`);
  console.log(`[Claude] Message: ${message.substring(0, 80)}...`);

  try {
    const output = execSync(cmd, {
      encoding: 'utf8',
      timeout: 120000, // 2 minute timeout
      maxBuffer: 10 * 1024 * 1024, // 10MB buffer
      cwd: HOME_DIR, // Run from home directory
      env: {
        ...process.env,
        CLAUDE_CONFIG_DIR: CLAUDE_CONFIG_DIR, // Isolated config for WhatsApp bot
      },
    });

    // Parse JSON output
    let result, response;
    try {
      result = JSON.parse(output);
      response = result.result || '';

      // Extract usage stats
      const usage = {
        cost: result.total_cost_usd || 0,
        inputTokens: result.usage?.input_tokens || 0,
        outputTokens: result.usage?.output_tokens || 0,
        contextWindow: 200000, // Default
      };

      // Get context window from model usage if available
      if (result.modelUsage) {
        const models = Object.values(result.modelUsage);
        if (models.length > 0) {
          usage.contextWindow = models[0].contextWindow || 200000;
          // Sum up tokens from all models
          usage.inputTokens = models.reduce((sum, m) => sum + (m.inputTokens || 0) + (m.cacheReadInputTokens || 0), 0);
          usage.outputTokens = models.reduce((sum, m) => sum + (m.outputTokens || 0), 0);
        }
      }

      // Update stats
      updateStats(effectiveSessionId, usage);

    } catch (parseErr) {
      // If JSON parsing fails, treat as plain text
      response = output.trim();
    }

    return { response: response.trim(), sessionId: effectiveSessionId };
  } catch (err) {
    console.error(`[Claude] Error: ${err.message}`);
    if (err.stdout) {
      // Try to parse JSON from stdout on error
      try {
        const result = JSON.parse(err.stdout);
        return { response: result.result?.trim() || err.stdout.trim(), sessionId: effectiveSessionId };
      } catch {
        return { response: err.stdout.trim(), sessionId: effectiveSessionId };
      }
    }
    throw err;
  }
}

async function startBot() {
  const sessions = loadSessions();
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

  // Silent logger to suppress Baileys' verbose JSON output
  const silentLogger = {
    level: 'silent',
    trace: () => {},
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: console.error,
    fatal: console.error,
    child: () => silentLogger,
  };

  const sock = makeWASocket({
    auth: state,
    logger: silentLogger,
  });

  // Save credentials when updated
  sock.ev.on('creds.update', saveCreds);

  // Handle connection updates
  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('\n[WhatsApp] Scan this QR code with WhatsApp:\n');
      qrcode.generate(qr, { small: true });
      console.log('\nWhatsApp → Settings → Linked Devices → Link a Device\n');
    }

    if (connection === 'close') {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      console.log('[WhatsApp] Connection closed, reconnecting:', shouldReconnect);
      if (shouldReconnect) {
        startBot();
      }
    } else if (connection === 'open') {
      console.log('[WhatsApp] Connected successfully!');
      console.log('[WhatsApp] Send a message to yourself to talk to Claude\n');
    }
  });

  // Handle incoming messages
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      // Skip if not a text message
      if (!msg.message?.conversation && !msg.message?.extendedTextMessage?.text) continue;

      // Skip messages from others (only respond to self-chat)
      const isFromMe = msg.key.fromMe;
      const chatId = msg.key.remoteJid;
      const isSelfChat = chatId === sock.user?.id?.replace(/:.*@/, '@');

      // Only process messages FROM you in your self-chat
      // This means you send a message, bot responds
      if (!isFromMe) continue;

      const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text;
      if (!text) continue;

      console.log(`[WhatsApp] Received: ${text.substring(0, 50)}...`);

      // Handle special commands
      if (text.toLowerCase() === '/new' || text.toLowerCase() === '/reset') {
        delete sessions[chatId];
        saveSessions(sessions);
        await sock.sendMessage(chatId, { text: 'Session cleared. Starting fresh conversation.' });
        continue;
      }

      if (text.toLowerCase() === '/status' || text.toLowerCase() === '/stats') {
        const sessionId = sessions[chatId];
        const sessionStats = sessionId ? getSessionStats(sessionId) : null;
        const weekly = getWeeklyStats();

        let statusText = '*Node Status*\n\n';

        if (sessionId && sessionStats) {
          const contextUsed = sessionStats.totalInputTokens + sessionStats.totalOutputTokens;
          const contextPercent = ((contextUsed / sessionStats.contextWindow) * 100).toFixed(1);

          statusText += `*Session*\n`;
          statusText += `ID: ${sessionId.substring(0, 8)}...\n`;
          statusText += `Turns: ${sessionStats.turns}\n`;
          statusText += `Context: ${contextPercent}% (${contextUsed.toLocaleString()} / ${sessionStats.contextWindow.toLocaleString()} tokens)\n`;
          statusText += `Session cost: $${sessionStats.totalCost.toFixed(4)}\n\n`;
        } else {
          statusText += `*Session*\nNo active session\n\n`;
        }

        statusText += `*Weekly Usage (7 days)*\n`;
        statusText += `Requests: ${weekly.totalRequests}\n`;
        statusText += `Tokens: ${(weekly.totalInputTokens + weekly.totalOutputTokens).toLocaleString()}\n`;
        statusText += `Cost: $${weekly.totalCost.toFixed(4)}`;

        await sock.sendMessage(chatId, { text: statusText });
        continue;
      }

      // Get existing session for this chat
      const existingSession = sessions[chatId];

      try {
        // Send typing indicator (ignore errors - connection may drop)
        await sock.sendPresenceUpdate('composing', chatId).catch(() => {});

        // Run Claude
        const { response, sessionId } = await runClaude(text, existingSession);

        // Save session mapping (always save since we generate IDs)
        if (sessionId !== existingSession) {
          sessions[chatId] = sessionId;
          saveSessions(sessions);
          console.log(`[Session] ${existingSession ? 'Updated' : 'Created'} session: ${sessionId}`);
        }

        // Send response (handles text and media)
        if (response) {
          const parts = parseMediaTags(response);
          for (const part of parts) {
            await sendMessagePart(sock, chatId, part);
          }
          console.log(`[WhatsApp] Sent response (${parts.length} parts)`);
        }

        await sock.sendPresenceUpdate('available', chatId).catch(() => {});

      } catch (err) {
        console.error('[Error]', err);
        // Try to send error message, but don't crash if connection is closed
        try {
          await sock.sendMessage(chatId, { text: `Error: ${err.message}` });
        } catch (sendErr) {
          console.error('[Error] Failed to send error message:', sendErr.message);
        }
      }
    }
  });
}

console.log('Starting WhatsApp-Claude bridge...\n');
startBot().catch(console.error);
