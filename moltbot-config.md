# Moltbot Configuration System

## Overview

JSON5-based configuration with validation, hot reload, and runtime overrides. Located in `/src/config/`.

## Configuration File

- **Path**: `~/.clawdbot/config.json5` (or `CLAWDBOT_CONFIG` env)
- **Format**: JSON5 (allows comments, trailing commas)
- **Resolution**: `resolveConfigPath()` with fallbacks

## Key Files

- `/src/config/types.*.ts` - Configuration type definitions
- `/src/config/validation.ts` - Zod schema validation
- `/src/config/runtime-overrides.ts` - Environment/CLI overrides
- `/src/gateway/config-reload.ts` - Hot reload system

## Configuration Schema

### Top-Level Structure

```json5
{
  "version": "2026.1.24",
  "gateway": { /* Gateway config */ },
  "agents": { /* Agent definitions */ },
  "channels": { /* Channel configs */ },
  "models": { /* Model providers */ },
  "cron": { /* Scheduled tasks */ },
  "hooks": { /* Webhook integrations */ },
  "plugins": { /* Plugin enablement */ },
  "skills": { /* Skill settings */ },
  "tools": { /* Tool policies */ },
  "sandbox": { /* Docker sandbox */ }
}
```

### Gateway Config

```json5
{
  "gateway": {
    "bind": "loopback",      // loopback | lan | tailnet | custom
    "port": 18789,
    "auth": {
      "mode": "token",       // token | password
      "token": "...",
      "allowTailscale": false
    },
    "controlUi": {
      "enabled": true
    },
    "tls": {
      "enabled": false,
      "cert": "/path/to/cert.pem",
      "key": "/path/to/key.pem"
    }
  }
}
```

### Agents Config

```json5
{
  "agents": {
    "defaults": {
      "model": {
        "provider": "anthropic",
        "modelId": "claude-opus-4-5",
        "thinking": "medium",
        "fallbacks": [
          { "provider": "openai", "modelId": "gpt-4o" }
        ]
      }
    },
    "list": [
      {
        "id": "main",
        "label": "Main Agent",
        "bindings": [
          {
            "match": { "channel": "discord", "guildId": "123" },
            "agentId": "main"
          }
        ]
      }
    ]
  }
}
```

### Channels Config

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
    },
    "whatsapp": {
      "enabled": true,
      "businessId": "${WA_BUSINESS_ID}",
      "accessToken": "${WA_ACCESS_TOKEN}"
    }
  }
}
```

### Models Config

```json5
{
  "models": {
    "mode": "merge",  // merge | replace
    "providers": {
      "anthropic": {
        "baseUrl": "https://api.anthropic.com",
        "apiKey": "${ANTHROPIC_API_KEY}",
        "models": [
          {
            "id": "claude-opus-4-5",
            "name": "Claude Opus 4.5",
            "api": "anthropic-messages",
            "reasoning": true,
            "contextWindow": 200000
          }
        ]
      },
      "openai": {
        "baseUrl": "https://api.openai.com/v1",
        "apiKey": "${OPENAI_API_KEY}",
        "models": [ /* ... */ ]
      }
    },
    "bedrockDiscovery": {
      "enabled": true,
      "regions": ["us-east-1", "us-west-2"]
    }
  }
}
```

### Skills Config

```json5
{
  "skills": {
    "install": {
      "preferBrew": true,
      "nodeManager": "pnpm"
    },
    "load": {
      "extraDirs": ["~/custom-skills", "/shared/skills"]
    }
  }
}
```

### Tools Config

```json5
{
  "tools": {
    "exec": {
      "approval": "ask",      // ask | notify | execute
      "timeout": 30000
    },
    "read": {
      "allowGlobs": ["**/*"],
      "denyGlobs": [".env*", "*.pem"]
    },
    "write": {
      "allowGlobs": ["src/**", "docs/**"],
      "denyGlobs": ["node_modules/**"]
    }
  }
}
```

### Sandbox Config

```json5
{
  "sandbox": {
    "enabled": true,
    "image": "node:20-slim",
    "volumes": [
      { "host": "./workspace", "container": "/workspace", "mode": "rw" }
    ],
    "network": false,
    "memory": "512m",
    "cpus": "1",
    "timeout": 60000,
    "tools": ["exec", "read", "write"]
  }
}
```

### Cron Config

```json5
{
  "cron": {
    "jobs": [
      {
        "id": "daily-summary",
        "schedule": "0 9 * * *",
        "agentId": "main",
        "message": "Generate daily summary"
      }
    ]
  }
}
```

### Hooks Config

```json5
{
  "hooks": {
    "endpoints": [
      {
        "url": "https://example.com/webhook",
        "events": ["session:after-run"],
        "secret": "${WEBHOOK_SECRET}"
      }
    ]
  }
}
```

## Environment Variable Substitution

Config values support `${VAR}` syntax:

```json5
{
  "channels": {
    "discord": {
      "token": "${DISCORD_TOKEN}"  // Resolved at runtime
    }
  }
}
```

## Validation

Located in `/src/config/validation.ts`:

```typescript
// Zod schema validation
const ClawdbotSchema = z.object({
  version: z.string(),
  gateway: GatewaySchema,
  agents: AgentsSchema,
  channels: ChannelsSchema,
  // ...
});

// Plugin-aware validation
validateConfig(config: unknown): ValidationResult {
  // Parse with Zod
  // Validate plugin configs
  // Return errors if any
}
```

## Runtime Overrides

`/src/config/runtime-overrides.ts`:

- Environment variable substitution
- CLI flag overrides
- Priority: CLI > Environment > Config file

## Hot Reload

`/src/gateway/config-reload.ts`:

### Reload Modes
```typescript
type ReloadMode = "off" | "restart" | "hot" | "hybrid";
```

- **off**: No automatic reload
- **restart**: Full restart on changes
- **hot**: Apply changes without restart
- **hybrid**: Hot reload when possible, restart when needed

### Reload Flow
```
File watcher detects change
  ↓
Validate new config
  ↓
Compare with current
  ↓
Apply changes (hot) or restart
  ↓
Reload plugins, channels, skills
  ↓
Broadcast config:reload event
```

## Configuration Type Definitions

Located in `/src/config/types.*.ts`:

- `types.ts` - Base types
- `types.agents.ts` - Agent config
- `types.channels.ts` - Channel config
- `types.models.ts` - Model provider config
- `types.sandbox.ts` - Sandbox config
- `types.tools.ts` - Tool policy config

## State Directory Structure

```
~/.clawdbot/
├── config.json5          # Main configuration
├── agents/
│   └── {agentId}/
│       ├── auth.json     # Auth profiles
│       ├── memory/       # Memory files
│       ├── sessions/     # Session transcripts
│       └── memory.db     # Vector index
├── skills/               # Managed skills
├── plugins/              # Plugin data
└── logs/                 # Log files
```
