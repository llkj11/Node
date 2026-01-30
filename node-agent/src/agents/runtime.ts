import type { Config } from "../config/schema.js";
import type { SessionStore } from "../sessions/store.js";

export type AgentRuntime = {
  config: Config;
  sessionStore?: SessionStore;
};

export function createAgentRuntime(config: Config, sessionStore?: SessionStore): AgentRuntime {
  return { config, sessionStore };
}
