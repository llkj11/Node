# TODO

## Core Parity (Moltbot-style)
- [x] Add SDK-based provider harness skeleton using `@mariozechner/pi-ai` + `@mariozechner/pi-coding-agent`
- [x] Adapt tool registry to pi-agent-core tool definitions
- [x] Wire sessions + transcripts to SDK session manager
- [x] Implement retries/fallbacks on rate limits
- [x] Add streaming support (delta events)
- [x] Provider-specific tool schema normalization (Claude/Gemini/OpenAI quirks)
- [x] Auth profile rotation + cooldowns (rate limit resilience)
- [x] Add Google Gemini + OpenRouter HTTP providers
- [x] Add OAuth/token auth profile support (file-based)
- [x] Add OAuth device code flow + token refresh tools
- [x] Add auth.json encryption + keychain/command key retrieval
- [x] Add OAuth provider presets registry
- [x] Auto-sync OAuth tokens from Claude CLI / Codex CLI / gcloud
- [x] Add onboarding wizard + config schema endpoints to gateway
- [x] Add gateway daemon/service CLI (install/start/stop/status)
- [x] Add basic gateway portal + config endpoints
- [x] Add workspace + memory Markdown layout and tools

## Parity Remaining (Next)
- [x] Add full gateway daemon management (uninstall, logs, health/probe CLI, deep status)
- [x] Add gateway discovery + remote access helpers (SSH/tailscale parity)
- [x] Add provider usage tracking (token counts per request/session, `/usage` endpoint)
- [x] Add Gemini subscription support (gcloud OAuth, quota fetching)
- [x] Add model presets (Default/Alt1/Alt2 with main+fallback, `/presets` endpoints)
- [ ] Expand portal UI (sessions list, approvals, tools, memory editor, live stream)
- [ ] Memory flush before compaction (silent prompt + write-to-memory)
- [ ] Memory embeddings + vector search (local/remote providers + config)
- [ ] Memory watcher/reindex scheduler + dirty flags
- [ ] Memory CLI (status/index/search) like Moltbot
- [ ] Workspace bootstrap markers for missing files + truncation limits
- [ ] Session→memory indexing toggle + sources config


## Foundations (Done)
- [x] Scaffold project structure in `node-agent/`
- [x] Config loader with JSON5 + env expansion
- [x] JSONL session store (basic)
- [x] Memory index (JSONL) + search + session sync
- [x] Cron store + scheduler
- [x] Tool registry + policy + built-in memory/cron tools
- [x] Harness loop + tool-call execution (non-SDK)
- [x] HTTP providers for OpenAI Responses + Anthropic Messages

## Integrations
- [x] WhatsApp integration wired to new harness
- [x] Gateway HTTP skeleton (health + chat)
- [x] Gateway WebSocket streaming + auth
- [x] Gateway tool list + invoke endpoints

## Memory + Skills
- [x] Skills loader (frontmatter + enable/disable)
- [x] Vector embeddings + hybrid search

## Security + Tooling
- [x] Tool approval workflow
- [x] Audit logging
- [x] Sandbox enforcement
- [x] Advanced transcript repair & compaction safeguards

## Ops
- [x] Config templates + docs
- [x] Tests for harness/tool policy
