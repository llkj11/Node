# Moltbot Model/API Handling

## Overview

Multi-model support with provider abstraction, authentication management, and automatic fallback.

## Key Files

- `/src/agents/model-auth.ts` - Auth profile management
- `/src/agents/model-fallback.ts` - Failover logic
- `/src/agents/model-selection.ts` - Model resolution
- `/src/agents/models-config.ts` - Configuration loading
- `/src/agents/model-catalog.ts` - Model registry
- `/src/agents/model-scan.ts` - Model discovery
- `/src/gateway/openai-http.ts` - OpenAI HTTP adapter
- `/src/gateway/openresponses-http.ts` - OpenResponses API

## Supported API Types

- `openai-completions` - OpenAI Chat Completions
- `openai-responses` - OpenAI Responses API
- `anthropic-messages` - Anthropic Messages API
- `google-generative-ai` - Google Gemini
- `github-copilot` - GitHub Copilot
- `bedrock-converse-stream` - AWS Bedrock

## Model Catalog

Central registry in `/src/agents/model-catalog.ts`:

```typescript
type ModelDefinitionConfig = {
  id: string;              // Model ID
  name: string;            // Display name
  api: ModelApi;           // API type
  reasoning?: boolean;     // Supports reasoning
  inputModes: string[];    // text, image, audio
  costs: {
    input: number;         // Per 1M tokens
    output: number;
  };
  contextWindow: number;   // Max tokens
};
```

## Provider Configuration

```typescript
// /src/config/types.models.ts
type ModelsConfig = {
  mode?: "merge" | "replace";
  providers?: Record<string, ModelProviderConfig>;
  bedrockDiscovery?: BedrockDiscoveryConfig;
};

type ModelProviderConfig = {
  baseUrl: string;
  apiKey?: string;
  auth?: "api-key" | "aws-sdk" | "oauth" | "token";
  api?: ModelApi;
  models: ModelDefinitionConfig[];
};
```

## Configuration Example

```json5
{
  "models": {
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
        "models": [
          {
            "id": "gpt-4o",
            "name": "GPT-4o",
            "api": "openai-completions",
            "contextWindow": 128000
          }
        ]
      }
    }
  }
}
```

## Authentication System

Located in `/src/agents/model-auth.ts`:

### Auth Profiles
```typescript
// Storage: ~/.clawdbot/agents/{agentId}/auth.json
type AuthProfile = {
  id: string;
  type: "api-key" | "oauth" | "token-refresh" | "aws-sdk";
  provider: string;
  credentials: Credentials;
  lastUsed?: Date;
};
```

### Profile Types
- **API Key**: Static key authentication
- **OAuth Token**: OAuth2 flow tokens
- **Token Refresh**: Auto-refreshing tokens
- **AWS SDK**: AWS credential chain

### Profile Ordering
1. Last-used first (for continuity)
2. Round-robin fallback on failure
3. Respects cooldown periods

### Credential Sources
1. Environment variables
2. Stored profiles (`auth.json`)
3. System keychain

## Model Selection

```typescript
// /src/agents/model-selection.ts
resolveModel(config: ModelConfig): ModelDefinition {
  // 1. Parse provider/model ID
  // 2. Look up in ModelRegistry
  // 3. Validate model exists
  // 4. Return ModelDefinition with metadata
}
```

### Model Aliases
Normalized IDs for common models:
- `claude-3` → `claude-3-opus-20240229`
- `gpt-4` → `gpt-4-turbo`

## Fallback System

Located in `/src/agents/model-fallback.ts`:

### Failover Flow
```
Attempt with Profile A
  ↓ (on error)
Classify Error
  ↓
Check Profile A Cooldown (15s default)
  ↓
Rotate to Profile B
  ↓
Downgrade Thinking Level (if reasoning failed)
  ↓
Try Fallback Model (if configured)
  ↓
Fail or Success
```

### Error Classification
```typescript
classifyFailoverReason(error: Error): FailoverReason {
  // Returns: auth | rate_limit | context_overflow | timeout | unknown
}
```

- **auth**: Invalid/expired credentials (401, 403)
- **rate_limit**: Rate limited (429)
- **context_overflow**: Token limit exceeded
- **timeout**: Request timeout
- **unknown**: Other failures

### Cooldown Tracking
```typescript
// Track failures with cooldown period
trackProfileFailure(profileId: string, reason: FailoverReason): void
isProfileInCooldown(profileId: string): boolean
```

## Special Provider Handling

### OpenAI Responses API
`/src/gateway/openresponses-http.ts`:
- Custom implementation for reasoning support
- Streaming with thinking tokens

### Google Gemini
`/src/agents/pi-embedded-runner/google.js`:
- Thinking token handling
- Turn order fixes (Google quirks)

### Anthropic
- Tool name adjustments for OAuth
- Magic string scrubbing for refusal testing

### AWS Bedrock
`/src/agents/models-config.ts`:
- Auto-discovery with region/provider filtering
- Dynamic model enumeration
- AWS SDK credential chain

## Context Window Management

```typescript
// /src/agents/pi-embedded-runner/run.ts
const CONTEXT_WINDOW_HARD_MIN_TOKENS = 256;
const CONTEXT_WINDOW_WARN_BELOW_TOKENS = 2000;

evaluateContextWindowGuard(model: ModelDefinition): void {
  // Block if insufficient context
  // Warn if approaching limits
}
```

## Using Models in Config

```json5
{
  "agents": {
    "defaults": {
      "model": {
        "provider": "anthropic",
        "modelId": "claude-opus-4-5",
        "thinking": "medium",
        "fallbacks": [
          { "provider": "openai", "modelId": "gpt-4o" },
          { "provider": "google", "modelId": "gemini-pro" }
        ]
      }
    }
  }
}
```
