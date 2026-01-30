# Moltbot Integrations (Extensions)

## Overview

Extensions provide channel integrations and plugins. Located in `/extensions/` with 28 total extensions.

## Extension Architecture

Each extension is a workspace package with:

```
extension/
├── package.json      # Declares entrypoints
├── index.ts          # Main plugin file
└── ...               # Additional files
```

### Package.json Structure

```json
{
  "name": "@clawdbot/discord",
  "clawdbot": {
    "extensions": ["./index.ts"]
  }
}
```

### Plugin Registration

```typescript
// index.ts
import { ClawdbotPluginApi } from "@clawdbot/core";

export function register(api: ClawdbotPluginApi) {
  api.registerChannel({ plugin: myChannelPlugin });
}
```

## Built-in Channel Extensions (27)

### Messaging Channels
- **discord** - Discord bot integration
- **telegram** - Telegram bot
- **signal** - Signal messenger
- **slack** - Slack workspace
- **whatsapp** - WhatsApp Business API
- **imessage** - Apple iMessage
- **bluebubbles** - BlueBubbles (iMessage bridge)
- **zalo** / **zalouser** - Zalo messenger
- **msteams** - Microsoft Teams
- **matrix** - Matrix protocol
- **nextcloud-talk** - Nextcloud Talk
- **tlon** - Tlon/Urbit

### Authentication Extensions
- **google-gemini-cli-auth** - Google Gemini OAuth
- **google-antigravity-auth** - Google Antigravity
- **qwen-portal-auth** - Qwen portal auth
- **copilot-proxy** - GitHub Copilot proxy

### Feature Extensions
- **voice-call** - Voice calling support
- **llm-task** - LLM task execution
- **open-prose** - Prose/writing features
- **diagnostics-otel** - OpenTelemetry diagnostics

### Memory Extensions
- **memory-lancedb** - LanceDB vector storage
- **memory-core** - Core memory functions

### Other
- **nostr** - Nostr protocol
- **lobster** - Lobster integration

## Channel Plugin Interface

```typescript
export type ChannelPlugin = {
  id: string;
  name: string;
  description: string;
  runtime: ChannelRuntime;
  configSchema?: ClawdbotPluginConfigSchema;
};

export type ChannelRuntime = {
  start(): Promise<void>;
  stop(): Promise<void>;
  send(message: OutgoingMessage): Promise<void>;
  onMessage(handler: MessageHandler): void;
};
```

## Plugin Lifecycle

### 1. Discovery (`/src/plugins/discovery.ts`)
```typescript
scanWorkspacePlugins() → {
  // Find package.json with "clawdbot.extensions" field
}
```

### 2. Loading (`/src/plugins/loader.ts`)
- Dynamic imports via `jiti` (TypeScript ESM loader)
- Error handling with graceful degradation
- Version pinning checks

### 3. Manifest Registry (`/src/plugins/manifest-registry.ts`)
- Cache plugin metadata
- Config schema registration
- Permission declarations

### 4. Service Injection (`/src/plugins/services.ts`)
```typescript
export type PluginServices = {
  config: ClawdbotConfig;
  runtime: PluginRuntime;
  logger: PluginLogger;
  channels: ChannelManager;
  hooks: HookRegistry;
  tools: ToolRegistry;
  gateway: GatewayMethodRegistry;
};
```

## Channel Message Flow

```
Incoming message from channel
  ↓
Channel-specific parser
  ↓
Normalized message format
  ↓
Routing resolution (/src/routing/resolve-route.ts)
  ↓
Agent/session determination via bindings
  ↓
Agent core execution
  ↓
Channel-specific serializer
  ↓
Formatted output to channel
```

## Discord Integration Example

```typescript
// /extensions/discord/index.ts
import { ClawdbotPluginApi } from "@clawdbot/core";
import { discordPlugin, setDiscordRuntime } from "./plugin";

export function register(api: ClawdbotPluginApi) {
  setDiscordRuntime(api.runtime);
  api.registerChannel({ plugin: discordPlugin });
}
```

## Configuration

```json5
{
  "channels": {
    "discord": {
      "enabled": true,
      "token": "${DISCORD_TOKEN}",
      "guildId": "1234567890"
    },
    "telegram": {
      "enabled": true,
      "botToken": "${TG_BOT_TOKEN}"
    },
    "slack": {
      "enabled": true,
      "botToken": "${SLACK_BOT_TOKEN}",
      "appToken": "${SLACK_APP_TOKEN}"
    }
  }
}
```

## Adding Custom Integrations

1. Create extension directory in `/extensions/`
2. Add `package.json` with `clawdbot.extensions` field
3. Implement `register(api)` function
4. Use `api.registerChannel()` or other registration methods
5. Add channel config to `config.json5`
