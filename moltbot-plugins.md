# Moltbot Plugin Architecture

## Overview

Extensible plugin system for adding channels, tools, hooks, and custom functionality. Located in `/src/plugins/`.

## Plugin Lifecycle

```
┌─────────────────────────────────────────────────────────┐
│                    1. Discovery                          │
│         (Scan workspace for plugin packages)            │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                     2. Loading                           │
│          (Dynamic import via jiti/ESM loader)           │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                  3. Manifest Registry                    │
│        (Cache metadata, register config schemas)        │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                 4. Service Injection                     │
│            (Provide runtime context to plugin)          │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│                   5. Registration                        │
│       (Plugin registers channels, tools, hooks, etc.)   │
└─────────────────────────────────────────────────────────┘
```

## Key Files

- `/src/plugins/discovery.ts` - Plugin discovery
- `/src/plugins/loader.ts` - Dynamic loading
- `/src/plugins/manifest-registry.ts` - Metadata cache
- `/src/plugins/services.ts` - Service injection
- `/src/plugins/runtime.ts` - Plugin runtime
- `/src/plugins/types.ts` - Type definitions
- `/src/plugins/tools.ts` - Tool registration

## Plugin Package Structure

```
my-plugin/
├── package.json
├── index.ts           # Main entry point
├── plugin.ts          # Plugin implementation
└── ...
```

### package.json

```json
{
  "name": "@clawdbot/my-plugin",
  "version": "1.0.0",
  "main": "./dist/index.js",
  "clawdbot": {
    "extensions": ["./index.ts"]
  }
}
```

### index.ts

```typescript
import { ClawdbotPluginApi } from "@clawdbot/core";
import { myPlugin } from "./plugin";

export function register(api: ClawdbotPluginApi) {
  // Register your plugin components
  api.registerChannel({ plugin: myPlugin });
  api.registerTool(myToolFactory);
  api.registerHook("session:after-run", myHookHandler);
}
```

## Plugin API

```typescript
type ClawdbotPluginApi = {
  // Register a channel integration
  registerChannel(opts: {
    plugin: ChannelPlugin
  }): void;

  // Register a tool
  registerTool(
    factory: ClawdbotPluginToolFactory,
    opts?: ClawdbotPluginToolOptions
  ): void;

  // Register a lifecycle hook
  registerHook(
    entry: HookEntry,
    handler: InternalHookHandler
  ): void;

  // Register a CLI command
  registerCommand(
    def: ClawdbotPluginCommandDefinition
  ): void;

  // Register a gateway method
  registerGatewayMethod(
    opts: ClawdbotPluginGatewayMethod
  ): void;

  // Register an auth provider
  registerAuthProvider(
    provider: ProviderPlugin
  ): void;
};
```

## Plugin Discovery

`/src/plugins/discovery.ts`:

```typescript
scanWorkspacePlugins(): PluginPackage[] {
  // Find all packages with "clawdbot.extensions" field
  // Resolve extension file paths
  // Return plugin metadata
}
```

### Discovery Locations

1. Workspace `node_modules`
2. Workspace `extensions/` directory
3. Global `~/.clawdbot/plugins/`

## Plugin Loading

`/src/plugins/loader.ts`:

```typescript
loadPlugin(path: string): Plugin {
  // Dynamic import via jiti (TypeScript ESM)
  // Error handling with graceful degradation
  // Version pinning checks
}
```

### Error Handling

- Plugins that fail to load are skipped
- Errors logged but don't crash system
- Graceful degradation

## Plugin Services

`/src/plugins/services.ts`:

```typescript
type PluginServices = {
  config: ClawdbotConfig;
  runtime: PluginRuntime;
  logger: PluginLogger;
  channels: ChannelManager;
  hooks: HookRegistry;
  tools: ToolRegistry;
  gateway: GatewayMethodRegistry;
};
```

### Service Access

```typescript
export function register(api: ClawdbotPluginApi) {
  // Access runtime
  const runtime = api.runtime;

  // Access config
  const config = runtime.config;

  // Access logger
  const logger = runtime.logger;
}
```

## Tool Registration

`/src/plugins/tools.ts`:

### Tool Factory Pattern

```typescript
type ClawdbotPluginToolFactory = (context: ToolContext) => Tool;

type ToolContext = {
  config: ClawdbotConfig;
  workspace: string;
  agentId: string;
  sessionKey: string;
  sandbox: boolean;
};
```

### Example Tool

```typescript
const myToolFactory: ClawdbotPluginToolFactory = (context) => ({
  name: "my_tool",
  description: "Does something useful",
  parameters: {
    type: "object",
    properties: {
      input: { type: "string" }
    },
    required: ["input"]
  },
  execute: async (params) => {
    // Tool logic here
    return { result: "success" };
  }
});

api.registerTool(myToolFactory, {
  policy: "allow"  // or "ask" or "deny"
});
```

## Hook System

`/src/hooks/`:

### Built-in Hooks

| Hook | When Triggered |
|------|----------------|
| `session:before-run` | Before agent executes |
| `session:after-run` | After completion |
| `message:before-send` | Before channel delivery |
| `transcript:update` | When session updated |
| `config:reload` | On config change |

### Hook Registration

```typescript
api.registerHook("session:after-run", async (event) => {
  const { agentId, sessionKey, result } = event;
  // Handle event
});
```

### Hook Handler

```typescript
type HookHandler = (event: HookEvent) => Promise<void>;

type HookEvent = {
  type: string;
  timestamp: Date;
  payload: unknown;
};
```

## Gateway Methods

Custom RPC methods for the gateway:

```typescript
api.registerGatewayMethod({
  name: "myPlugin.customMethod",
  handler: async (params) => {
    // Handle request
    return { result: "success" };
  },
  schema: {
    input: { /* JSON schema */ },
    output: { /* JSON schema */ }
  }
});
```

## Channel Plugin

```typescript
type ChannelPlugin = {
  id: string;
  name: string;
  description: string;
  runtime: ChannelRuntime;
  configSchema?: ClawdbotPluginConfigSchema;
};

type ChannelRuntime = {
  start(): Promise<void>;
  stop(): Promise<void>;
  send(message: OutgoingMessage): Promise<void>;
  onMessage(handler: MessageHandler): void;
};
```

## Auth Provider Plugin

```typescript
type ProviderPlugin = {
  id: string;
  name: string;
  type: "oauth" | "api-key" | "token";
  authenticate(): Promise<Credentials>;
  refresh?(credentials: Credentials): Promise<Credentials>;
};

api.registerAuthProvider({
  id: "my-provider",
  name: "My Provider",
  type: "oauth",
  authenticate: async () => {
    // OAuth flow
    return { accessToken: "..." };
  }
});
```

## Plugin Configuration

### Config Schema

```typescript
api.registerConfigSchema({
  type: "object",
  properties: {
    myPlugin: {
      type: "object",
      properties: {
        enabled: { type: "boolean" },
        apiKey: { type: "string" }
      }
    }
  }
});
```

### Accessing Config

```typescript
const pluginConfig = config.plugins?.myPlugin;
```

## Plugin Manifest

`/src/plugins/manifest-registry.ts`:

```typescript
type PluginManifest = {
  id: string;
  name: string;
  version: string;
  description: string;
  permissions: string[];
  configSchema?: JSONSchema;
};
```

## Plugin Commands

CLI commands from plugins:

```typescript
api.registerCommand({
  name: "my-command",
  description: "Does something",
  options: [
    { name: "--flag", description: "A flag" }
  ],
  handler: async (args, opts) => {
    // Command logic
  }
});
```

## Example: Complete Plugin

```typescript
// index.ts
import { ClawdbotPluginApi } from "@clawdbot/core";

export function register(api: ClawdbotPluginApi) {
  const logger = api.runtime.logger;

  // Register a tool
  api.registerTool((context) => ({
    name: "weather",
    description: "Get weather for a location",
    parameters: {
      type: "object",
      properties: {
        location: { type: "string" }
      },
      required: ["location"]
    },
    execute: async ({ location }) => {
      const weather = await fetchWeather(location);
      return { weather };
    }
  }));

  // Register a hook
  api.registerHook("session:after-run", async (event) => {
    logger.info("Session completed", { sessionKey: event.sessionKey });
  });

  // Register a gateway method
  api.registerGatewayMethod({
    name: "weather.get",
    handler: async ({ location }) => {
      return await fetchWeather(location);
    }
  });

  logger.info("Weather plugin loaded");
}
```
