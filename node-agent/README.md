# Node Agent

Custom agent harness merging Moltbot patterns with your WhatsApp-first workflow.

## Quick Start

### One-line install (local repo)

```
bash scripts/install.sh
node-agent
```

When you run `node-agent` with no arguments, it starts the gateway, launches the portal, and auto-starts the wizard.

### Curl install (when hosted)

```
curl -fsSL https://your-host/install.sh | bash
```

1) Copy the config template:

```
cp config.example.json5 ~/.node-agent/config.json5
```

2) Set API keys in your environment (or inline in config):

```
export ANTHROPIC_API_KEY=...
export OPENAI_API_KEY=...
```

3) Start the agent:

```
npm run dev
```

### Gateway CLI (daemon/service)

```
npm run build
node dist/cli.js gateway install
node dist/cli.js gateway start
node dist/cli.js gateway status
```

Or in dev:

```
npm run cli -- gateway run --open
```

Wizard (terminal):

```
node dist/cli.js wizard
```

## Gateway

- `GET /health`
- `GET /status`
- `GET /` (portal)
- `GET /portal` (portal)
- `POST /wizard/start`
- `POST /wizard/next`
- `POST /wizard/status`
- `POST /wizard/cancel`
- `GET /config/schema`
- `GET /config`
- `POST /config`
- `POST /chat` with `{ messages, sessionKey?, workspaceDir? }`
- `GET /tools`
- `GET /sessions`
- `POST /tools/invoke` with `{ name, input }`
- `GET /approvals`
- `POST /approvals/approve` with `{ id }`
- `POST /approvals/deny` with `{ id, reason? }`
- WebSocket: `ws://host:port/chat/stream`

Auth: set `gateway.auth.mode = "token"` and provide token via `Authorization: Bearer ...`, `x-node-agent-token`, or `?token=`.

Portal: `http://127.0.0.1:18789/portal?token=...`

## WhatsApp

- Uses Baileys and QR login.
- `selfOnly: true` means it only responds to your own messages (self-chat).
- Use `/new` in chat to reset the session mapping for that thread (also writes a session snapshot to `memory/YYYY-MM-DD-<chat>.md`).

## Notes
- Default provider mode is `sdk` (pi-ai/pi-coding-agent). Set `models.providerMode` to `http` to use direct HTTP providers.
- Skills are loaded from `skills.loadDirs` with YAML frontmatter.
- Workspace files live under `agent.workspaceDir` (defaults to `~/node-agent-workspace`).

## Auth Profiles
- `models.auth.profilesFile` defaults to `~/.node-agent/agents/<agentId>/auth.json`.
- `models.auth.syncExternal` auto-imports OAuth tokens from Claude CLI, Codex CLI, and `gcloud`.
- Optional rotation keys per provider with `models.providers.<provider>.apiKeys` or file-backed profiles.
- File format:
```
{
  "profiles": [
    { "id": "openai-main", "provider": "openai", "apiKeyEnv": "OPENAI_API_KEY" },
    { "id": "openai-backup", "provider": "openai", "apiKey": "sk-..." },
    { "id": "anthropic-main", "provider": "anthropic", "apiKeyEnv": "ANTHROPIC_API_KEY" },
    {
      "id": "gemini-oauth",
      "provider": "google",
      "type": "token-refresh",
      "accessTokenEnv": "GEMINI_ACCESS_TOKEN",
      "refreshTokenEnv": "GEMINI_REFRESH_TOKEN",
      "tokenEndpoint": "https://oauth2.googleapis.com/token",
      "clientId": "${GEMINI_CLIENT_ID}",
      "clientSecret": "${GEMINI_CLIENT_SECRET}",
      "expiresAt": 1710000000000
    }
  ]
}
```
Auth profile types supported: `api-key`, `token`, `oauth`, `token-refresh`, `aws-sdk`.
Example AWS profile:
```
{ "id": "aws-main", "provider": "aws", "type": "aws-sdk", "awsProfile": "default", "awsRegion": "us-east-1" }
```

## Providers
- `openai`, `anthropic`, `google` (Gemini), and `openrouter` are supported in HTTP mode.
- Gemini auth defaults to `x-goog-api-key` and can be switched to `query` or `bearer` via `models.providers.google.authMode`.
- OpenRouter supports optional `appUrl`/`appName` headers for attribution.

## Auth Tools
Built-in tools for managing OAuth tokens:
- `auth_profiles_list` — list configured profiles (no secrets)
- `auth_profile_refresh` — force refresh a token/refresh profile
- `auth_device_start` — start OAuth device flow (returns user code + URL)
- `auth_device_poll` — poll for tokens after authorization
- `auth_sync_external` — pull OAuth tokens from local CLIs (Claude/Codex/gcloud)

## Memory (workspace Markdown)
- Daily log: `memory/YYYY-MM-DD.md`
- Curated memory: `MEMORY.md`
- Tools:
  - `memory_search` — search memory chunks
  - `memory_get` — read memory file content
  - `memory_append` — append to memory files

## Auth Encryption
- Enable `models.auth.encryption.enabled` to encrypt `auth.json` at rest (AES-256-GCM).
- Provide a secret via `models.auth.encryption.keyEnv`, `keyFile`, `keyCommand`, or `keychain`.
- `keyCommand` runs a local command to return the secret (stdout).
- `keychain` uses OS keychains (`security` on macOS, `secret-tool` on Linux) when available.
- If `auth.json` is encrypted, the key must be available to read or refresh tokens.

## OAuth Provider Presets
- Default presets: `google` (device code + token endpoints), `anthropic` (OAuth refresh), `openai-codex` (OAuth refresh).
- Add custom presets under `models.auth.providers`.

See `SCOPE.md` for the full project plan.
