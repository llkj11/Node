# Moltbot (Clawdbot) Architecture Overview

## Summary

Moltbot is a modular, extensible AI agent platform with sophisticated tool calling, memory management, and multi-channel support. The codebase is located at `/moltbot-2026.1.24/`.

## Core Components

| Component | Location | Purpose |
|-----------|----------|---------|
| Agents | `/src/agents/` | Core agent execution, model handling, tools, skills |
| Gateway | `/src/gateway/` | WebSocket server, HTTP APIs, chat routing |
| Channels | `/src/channels/` | Channel plugin base, routing, pairing |
| Memory | `/src/memory/` | Vector search, embeddings, session indexing |
| Config | `/src/config/` | Configuration types, validation, IO |
| Routing | `/src/routing/` | Session key building, binding resolution |
| Plugins | `/src/plugins/` | Plugin discovery, loading, service injection |
| Security | `/src/security/` | Audit system, filesystem checks |
| Hooks | `/src/hooks/` | Hook system, event listeners |
| CLI | `/src/cli/` | Command-line interface, commands |
| Infra | `/src/infra/` | Binary resolution, ports, environment |
| Extensions | `/extensions/` | Channel and plugin implementations (28 total) |
| Skills | `/skills/` | 54+ bundled skill definitions |

## Message Processing Flow

```
External Channel (Discord/Telegram/etc)
  ↓
Channel Handler (normalize message)
  ↓
Routing (resolve agent + session)
  ↓
Gateway Chat Method
  ↓
runEmbeddedPiAgent() with tools
  ↓
Tool Execution Loop
  ↓
Transcript Storage
  ↓
Channel Delivery (via bindings)
  ↓
External Channel (formatted response)
```

## Key Design Patterns

1. **Plugin-based Architecture**: Everything is extensible via plugins
2. **Multi-Model Support**: Abstract provider layer supports OpenAI, Anthropic, Google, Bedrock, etc.
3. **Hybrid Memory**: Vector + full-text search with multiple embedding providers
4. **Channel Abstraction**: Unified message handling across Discord, Telegram, Slack, WhatsApp, etc.
5. **Tool Policy System**: Fine-grained permission control per agent/provider/profile
6. **Hot Reload**: Configuration changes without restart

## Configuration

- **Main config**: `~/.clawdbot/config.json5`
- **State directory**: `~/.clawdbot/`
- **Agent data**: `~/.clawdbot/agents/{agentId}/`
- **Sessions**: `~/.clawdbot/agents/{agentId}/sessions/`
- **Memory files**: `~/.clawdbot/agents/{agentId}/memory/`

## Documentation Files

See individual documentation files for detailed analysis:

- `moltbot-skills.md` - Skills system
- `moltbot-integrations.md` - Extensions and channel integrations
- `moltbot-memory.md` - Memory and embeddings system
- `moltbot-models.md` - Multi-model API handling
- `moltbot-gateway.md` - Gateway server architecture
- `moltbot-harness.md` - Core execution harness
- `moltbot-config.md` - Configuration system
- `moltbot-security.md` - Security model and sandboxing
- `moltbot-routing.md` - Routing and session management
- `moltbot-plugins.md` - Plugin architecture
