# Moltbot Skills System

## Overview

The skills system allows defining, loading, and executing specialized capabilities. Skills are loaded from multiple sources and converted to tool definitions for the agent.

## Key Files

- `/src/agents/skills/workspace.ts` - Skill loading and merging
- `/src/agents/skills/config.ts` - Configuration resolution
- `/src/agents/skills/frontmatter.ts` - Metadata parsing
- `/src/agents/pi-tools.policy.ts` - Permission model and tool filtering
- `/skills/` - 54+ bundled skills directory

## Skill Sources

Skills are loaded via `loadWorkspaceSkillEntries()` from multiple sources:

1. **Bundled skills**: Internal skills in `resolveBundledSkillsDir()`
2. **Managed skills**: User-installed at `~/.clawdbot/skills`
3. **Workspace skills**: Project-specific in `{workspace}/skills`
4. **Extra directories**: Custom paths via `skills.load.extraDirs` config
5. **Plugin skills**: Skills from extensions via `resolvePluginSkillDirs()`

## Skill Structure

Each skill is defined using YAML frontmatter metadata:

```yaml
---
name: my-skill
description: What this skill does
tags: [utility, automation]
invocationPolicy:
  permissions: [read, write]
  requirements: [node]
  constraints: [sandbox]
---

# Skill content/instructions here
```

### Metadata Types

- `ClawdbotMetadata`: Name, description, tags, invocation policy
- `SkillInvocationPolicy`: Permissions, requirements, constraints

## Loading & Registration

```
loadSkillsFromDir()
  ↓
Import skills via @mariozechner/pi-coding-agent
  ↓
buildWorkspaceSkillSnapshot()
  ↓
Create runtime snapshot with metadata
  ↓
filterWorkspaceSkillEntries()
  ↓
Apply eligibility filters
```

### Filtering Criteria

Skills are filtered by `shouldIncludeSkill()` based on:

- **Platform**: node, browser, macos, ios, android
- **Context**: sandbox mode, integration mode
- **Configuration rules**: Per-skill enablement

## Skill Invocation

Skills are converted to CLI commands via `buildWorkspaceSkillCommandSpecs()`:

- Command naming sanitized: `sanitizeSkillCommandName()`
- Discord limits enforced: 32 chars max, ≤100 char descriptions
- Unique names resolved: `resolveUniqueSkillCommandName()`

## Execution Flow

```
Skills converted to tool definitions
  ↓
Injected into system prompt
  ↓
Model calls skill as tool
  ↓
Policy enforcement (pi-tools.policy.ts)
  ↓
Execute via exec tool or native handler
```

## Policy System

Located in `/src/agents/pi-tools.policy.ts`:

- **Global allowlist/denylist**: All agents
- **Provider-specific policies**: Per model provider
- **Agent-specific policies**: Single agent
- **Profile-level policies**: Certain auth methods
- **Subagent restrictions**: Limited tool sets for child agents

## Bundled Skills (54+)

Located in `/skills/` directory:

- 1password
- apple-notes
- discord
- github
- slack
- telegram
- and many more...

## Configuration

```json5
{
  "skills": {
    "install": {
      "preferBrew": true,
      "nodeManager": "pnpm"
    },
    "load": {
      "extraDirs": ["~/custom-skills"]
    }
  }
}
```

## Adding Custom Skills

1. Create a directory in `~/.clawdbot/skills/` or workspace `/skills/`
2. Add skill file with frontmatter metadata
3. Reload configuration or restart gateway
4. Skill appears in agent's available tools
