import type { Config } from "../config/schema.js";

export type ToolPolicyDecision = "allow" | "deny" | "prompt";

export type ToolPolicy = {
  decide: (toolName: string, args: Record<string, unknown>) => ToolPolicyDecision;
};

export function createToolPolicy(config: Config): ToolPolicy {
  const allow = new Set(config.tools.allowTools.map((tool) => tool.toLowerCase()));
  const deny = new Set(config.tools.denyTools.map((tool) => tool.toLowerCase()));
  const mode = config.tools.policyMode;

  return {
    decide: (toolName) => {
      const key = toolName.toLowerCase();
      if (deny.has(key)) return "deny";
      if (allow.has(key)) return "allow";
      return mode;
    }
  };
}
