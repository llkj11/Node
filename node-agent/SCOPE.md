# Node Agent Scope

## Vision
Build an open, extensible agent harness that combines the best of Moltbot's architecture with your current WhatsApp-facing Node agent, with strong persistence, tool execution, and autonomous scheduling.

## Primary Goals
- Replace the closed Claude Code harness with a first-party harness you control.
- Provide persistent memory (session transcripts + searchable knowledge store).
- Provide robust tool calling with policy enforcement and streaming updates.
- Support multi-model routing and rate-limit fallbacks.
- Enable autonomous behavior via cron-style scheduling and reminders.
- Support multiple channel integrations (starting with WhatsApp) and a plugin system.

## Non-Goals (For Initial Build)
- A full GUI control panel (gateway endpoints are enough).
- Large-scale multi-tenant hosting.
- Non-Node runtimes.

## Core Subsystems

### 1) Agent Harness
- Execution loop with tool-calling, streaming, retries, and compaction.
- Structured system prompt builder (skills, tools, workspace context).
- Transcript sanitation and tool result guarding.

### 2) Tool System
- JSON schema tool definitions.
- Tool registry, metadata, and policy checks.
- Streaming tool updates and final result hooks.

### 3) Models + Auth
- Provider abstraction (Anthropic, OpenAI, Google, local).
- Auth profile rotation + cooldowns for rate limits.
- Model fallback and thinking-level downgrade support.

### 4) Memory
- Persistent JSONL session transcripts.
- Vector + full-text indexing for semantic search.
- Memory tool to inject results into context.
- Sync job to auto-index updated transcripts.

### 5) Scheduler / Cron
- Durable job store.
- Cron expression support and human-friendly schedule helpers.
- Agent-facing tool for creating, listing, and cancelling jobs.
- Safe execution with approval gates.

### 6) Integrations
- WhatsApp as the first-class channel (Baileys).
- Extensible channel interface for Slack/Telegram/etc.
- Normalization of inbound/outbound message formats.

### 7) Gateway
- HTTP + WebSocket control plane.
- Chat stream endpoints + tool invocation API.
- Health, config, and scheduler endpoints.

### 8) Config + Plugins
- JSON5 config with env var overrides.
- Plugin discovery + registration.
- Skill loading from local directories.

### 9) Security + Auditing
- Sandbox boundaries for file/exec tools.
- Tool permission policy + user approval workflow.
- Audit logs for sensitive actions.

## Data Layout (Planned)
- `~/.node-agent/`
  - `agents/{agentId}/sessions/*.jsonl`
  - `agents/{agentId}/memory/*.md`
  - `agents/{agentId}/memory.db` (vector index)
  - `cron/jobs.json` (or sqlite)
  - `logs/`

## Phased Delivery

### Phase 1: Scaffolding (this step)
- Project structure, types, and module boundaries.
- Placeholder APIs for core subsystems.

### Phase 2: Harness + Tools
- Implement execution loop, tool registry, and policy.
- Start with filesystem tools and HTTP fetch.

### Phase 3: Memory + Sessions
- JSONL session store + transcript repair.
- Memory indexing and search tool.

### Phase 4: Cron + Autonomy
- Scheduler, durable store, and tool exposure.

### Phase 5: Integrations + Gateway
- WhatsApp integration parity with current bot.
- Gateway endpoints for chat + control.

### Phase 6: Multi-Model + Fallbacks
- Provider abstraction, auth profiles, and rate-limit handling.

## Open Questions
- Preferred default model/provider mix and fallback order.
- Desired sandbox scope and approval policies.
- Deployment target (local only vs server).
- Memory backend preference (SQLite + sqlite-vec vs LanceDB).
