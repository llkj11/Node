# Moltbot Security Model

## Overview

Security features including audit system, sandboxing, tool policies, and file restrictions. Located in `/src/security/` and `/src/agents/`.

## Security Audit System

Located in `/src/security/audit.ts`:

### Audit Checks

| Check | Category | Description |
|-------|----------|-------------|
| Filesystem permissions | Critical | State dir world/group writable |
| Secrets in config | Critical | API keys, tokens in config |
| Channel security | Warn | Open DMs, public groups |
| Hooks hardening | Warn | TLS, authentication |
| Attack surface | Info | Exposed endpoints |
| Small model risk | Warn | Low-context models |
| Plugin trust | Warn | Unreviewed plugins |

### Audit Finding Format

```typescript
type SecurityAuditFinding = {
  checkId: string;
  severity: "info" | "warn" | "critical";
  title: string;
  detail: string;
  remediation?: string;
};
```

### Running Audit

```bash
clawdbot doctor --security
```

## Sandbox System

Located in `/src/agents/sandbox.ts`:

### Docker-based Code Execution

```json5
{
  "sandbox": {
    "enabled": true,
    "image": "node:20-slim",
    "volumes": [
      {
        "host": "./workspace",
        "container": "/workspace",
        "mode": "rw"  // or "ro" for read-only
      }
    ],
    "network": false,         // No network access
    "memory": "512m",         // Memory limit
    "cpus": "1",              // CPU limit
    "timeout": 60000,         // Execution timeout (ms)
    "tools": ["exec", "read", "write"]  // Allowed tools
  }
}
```

### Isolation Features

- **Separate workspace root**: Agent sees only mounted paths
- **Limited tool set**: Only whitelisted tools available
- **Network restrictions**: Configurable network access
- **Resource limits**: Memory/CPU constraints
- **Timeout enforcement**: Kill long-running processes

### Sandbox Configuration

```typescript
// /src/config/types.sandbox.ts
type SandboxConfig = {
  enabled: boolean;
  image: string;
  volumes: VolumeMount[];
  network: boolean;
  memory: string;
  cpus: string;
  timeout: number;
  tools: string[];
};
```

## Tool Policy System

Located in `/src/agents/tool-policy.ts` and `/src/agents/pi-tools.policy.ts`:

### Permission Levels

1. **Global**: Applies to all agents
2. **Provider**: Model provider-specific
3. **Agent**: Single agent only
4. **Group**: Channel/workspace specific
5. **Profile**: Certain auth methods

### Tool Allowlist/Denylist

```json5
{
  "tools": {
    "exec": true,           // Allowed
    "process": false,       // Denied
    "read": {
      "allowGlobs": ["*.md", "src/**"],
      "denyGlobs": [".env*", "*.pem", "credentials/**"]
    },
    "write": {
      "allowGlobs": ["src/", "docs/"],
      "denyGlobs": ["dist/", "node_modules/"]
    }
  }
}
```

### Policy Enforcement

```typescript
// /src/agents/pi-tools.policy.ts
enforceToolPolicy(tool: Tool, context: Context): boolean {
  // 1. Check global allowlist/denylist
  // 2. Check provider-specific policies
  // 3. Check agent-specific policies
  // 4. Check profile-level policies
  // 5. Check subagent restrictions
  return allowed;
}
```

## Exec Approval System

Located in `/src/agents/bash-tools.exec.ts`:

### Approval Modes

```typescript
type ApprovalMode = "ask" | "notify" | "execute";
```

- **ask**: Require user approval before execution
- **notify**: Notify user, but execute immediately
- **execute**: Execute without notification

### Approval Workflow

```
Tool requests exec
  ↓
Check approval mode
  ↓
If "ask": Send approval request → Wait for response
  ↓
If approved or "execute": Run command
  ↓
Return result
```

### Approval Manager

`/src/gateway/exec-approval-manager.ts`:

```typescript
class ExecApprovalManager {
  requestApproval(command: string): Promise<boolean>;
  approveRequest(requestId: string): void;
  denyRequest(requestId: string): void;
}
```

## File Restrictions

### Restricted Paths

```typescript
const RESTRICTED_PATHS = [
  ".env",
  ".env.local",
  ".env.*",
  "credentials",
  "credentials.json",
  "~/.clawdbot/auth.json",      // Auth store
  "~/.clawdbot/credentials",     // Web provider creds
  "*.pem",
  "*.key",
  "id_rsa",
  "id_ed25519"
];
```

### File Access Control

```typescript
// Check if path is allowed
isPathAllowed(path: string, operation: "read" | "write"): boolean {
  // Check against restricted paths
  // Check tool policy allowGlobs/denyGlobs
  // Return result
}
```

## Tool Result Validation

`/src/agents/session-tool-result-guard.ts`:

```typescript
validateToolResult(result: ToolResult): ValidationResult {
  // Check for sensitive data in output
  // Sanitize if necessary
  // Return validated result
}
```

## Authentication Security

### Auth Profile Storage

```
~/.clawdbot/agents/{agentId}/auth.json
```

- Encrypted at rest (when supported)
- Profile-level access control
- Credential rotation support

### Token Handling

- Tokens stored securely
- Environment variable support
- Keychain integration (macOS/Linux)

## Channel Security

### DM Security

- Per-peer session isolation
- Rate limiting
- Message size limits

### Group Security

- Role-based access
- Admin controls
- Audit logging

## Network Security

### Gateway Security

- TLS support
- Token/password auth
- Tailscale integration
- Certificate pinning

### Webhook Security

- HTTPS required
- Secret signing
- Request validation

## Security Best Practices

### For Users

1. Use sandbox mode for untrusted code
2. Enable TLS for remote gateways
3. Use environment variables for secrets
4. Regular security audits (`clawdbot doctor --security`)
5. Review plugin permissions before enabling

### For Plugin Developers

1. Declare required permissions in manifest
2. Validate all inputs
3. Use least-privilege principle
4. Document security considerations
5. Handle errors gracefully

## Audit Command

```bash
# Run security audit
clawdbot doctor --security

# Output example:
# ✓ Filesystem permissions OK
# ⚠ Channel security: Open DMs enabled
#   → Consider restricting DM access
# ✗ Secrets in config: API key found in config.json5
#   → Use environment variables instead
```
