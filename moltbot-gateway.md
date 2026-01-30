# Moltbot Gateway System

## Overview

WebSocket-based server providing HTTP APIs, chat routing, and real-time communication. Located in `/src/gateway/` (100+ files).

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Gateway Server                        │
│              (WebSocket + HTTP Endpoints)                │
├─────────────────────────────────────────────────────────┤
│  Control UI  │  Chat API  │  Models API  │  Health API  │
├─────────────────────────────────────────────────────────┤
│                 Gateway Methods (RPC)                    │
├─────────────────────────────────────────────────────────┤
│  Auth  │  Protocol  │  TLS  │  Canvas Host  │  Nodes    │
└─────────────────────────────────────────────────────────┘
```

## Key Files

- `/src/gateway/server.impl.ts` - Main server implementation
- `/src/gateway/client.ts` - Gateway client (GatewayClient)
- `/src/gateway/auth.ts` - Authentication
- `/src/gateway/protocol/` - WebSocket protocol
- `/src/gateway/server-methods/` - RPC methods
- `/src/gateway/server-chat.ts` - Chat handling
- `/src/gateway/server-node-events.ts` - Event system
- `/src/gateway/server/tls.ts` - TLS support

## Server Initialization

`startGatewayServer()` in `/src/gateway/server.impl.ts`:

```
1. Load configuration
2. Initialize plugins
3. Start sibling services (canvas host, tailscale)
4. Attach WebSocket handlers
5. Register gateway methods
6. Start health check loop
7. Listen for config reloads
```

## Gateway Modes

```typescript
type GatewayBind = "loopback" | "lan" | "tailnet" | "custom";
```

- **loopback** (127.0.0.1): Local-only access
- **lan** (0.0.0.0): Network accessible
- **tailnet**: Tailscale IPv4 only
- **custom**: Override host directly

## Configuration

```json5
{
  "gateway": {
    "bind": "loopback",
    "port": 18789,
    "auth": {
      "mode": "token"  // or "password"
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

## Authentication

Located in `/src/gateway/auth.ts`:

### Auth Modes
- **Token mode**: Shared token stored in config
- **Password mode**: Shared password
- **Tailscale**: Identity headers (requires `allowTailscale=true`)
- **TLS Fingerprint**: Certificate pinning for remote gateways

### Token Validation
```typescript
validateGatewayAuth(request: Request): AuthResult {
  // Check Authorization header
  // Validate against stored token/password
  // Check Tailscale identity if enabled
}
```

## Protocol

Located in `/src/gateway/protocol/`:

- WebSocket binary frames
- Protocol version negotiation
- Message sequence tracking (gap detection)
- Compression support (optional)

### Message Format
```typescript
type GatewayMessage = {
  seq: number;           // Sequence number
  type: string;          // Method name
  payload: unknown;      // Request/response data
  correlationId?: string; // For request/response matching
};
```

## Gateway Client

`GatewayClient` in `/src/gateway/client.ts`:

```typescript
class GatewayClient {
  // Connection management
  connect(): Promise<void>
  disconnect(): void

  // Auto-reconnect with exponential backoff
  // Tick-based liveness detection (30s timeout)

  // Request/response
  call<T>(method: string, params: unknown): Promise<T>

  // Certificate fingerprint validation
}
```

## Gateway Methods (RPC)

Located in `/src/gateway/server-methods/`:

### Chat Methods
- `chat.stream` - Stream agent execution
- `chat.abort` - Abort running chat

### Channel Methods
- Channel configuration
- Pairing status
- Channel enable/disable

### Session Methods
- `session.load` - Load session transcript
- `session.save` - Save session
- `session.delete` - Delete session
- `session.list` - List sessions

### Config Methods
- `config.reload` - Reload configuration
- `config.validate` - Validate config
- `config.patch` - Apply config patches

### Model Methods
- `models.catalog` - Query model catalog
- `models.auth` - Model authentication

### Cron Methods
- Schedule jobs
- List scheduled jobs
- Cancel jobs

### Health Methods
- `health.status` - System status
- `health.uptime` - Uptime info

### Node Methods
- Mobile node discovery
- Node management

## Event System

Located in `/src/gateway/server-node-events.ts`:

```typescript
// Node subscriptions for mobile/remote clients
subscribeNode(nodeId: string, events: string[]): void

// Event broadcasting
broadcastEvent(event: GatewayEvent): void

// Real-time updates
// - Config changes
// - Channel status
// - Session updates
```

## Chat Handling

`/src/gateway/server-chat.ts`:

```typescript
createAgentEventHandler(): EventHandler {
  // WebSocket chat events
  // Stream messages as they arrive
  // Build replies with tool execution updates
  // Deliver to requested channels
}
```

### Chat Flow
```
WebSocket message received
  ↓
Parse chat request
  ↓
Resolve agent + session
  ↓
runEmbeddedPiAgent()
  ↓
Stream responses to client
  ↓
Store transcript
```

## TLS Support

`/src/gateway/server/tls.ts`:

- Auto-generate self-signed certs
- Load custom certs/keys from paths
- Support CA bundles for mTLS

```json5
{
  "gateway": {
    "tls": {
      "enabled": true,
      "cert": "/path/to/cert.pem",
      "key": "/path/to/key.pem",
      "ca": "/path/to/ca.pem"  // Optional for mTLS
    }
  }
}
```

## Key Services

### Health Cache
- Real-time system status
- Memory/CPU monitoring
- Service health checks

### Node Registry
- Mobile device tracking
- Remote client management
- Connection state

### Channel Manager
- Multi-channel coordination
- Message routing
- Status monitoring

### Cron Service
- Scheduled job execution
- Job persistence
- Failure handling

### Reload Handlers
- Hot config updates
- Plugin reloading
- Channel restart

## Control UI

Browser-based management interface:
- Enable/disable via `controlUi.enabled`
- Access at gateway URL
- Session management
- Channel configuration
- Real-time logs
