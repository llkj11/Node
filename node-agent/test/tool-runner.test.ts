import assert from "node:assert/strict";
import { ToolRegistry } from "../src/tools/registry.js";
import { createToolRunner } from "../src/tools/runner.js";
import { createToolPolicy } from "../src/tools/policy.js";
import type { Config } from "../src/config/schema.js";
import { createApprovalStore } from "../src/approvals/store.js";
import { createAuditLogger } from "../src/security/audit-log.js";

function createConfig(): Config {
  return {
    agentId: "test",
    dataDir: "/tmp/node-agent-test",
    agent: { workspaceDir: "/tmp/node-agent-workspace" },
    gateway: { enabled: false, host: "127.0.0.1", port: 1, auth: { mode: "none", token: "" } },
    models: {
      providerMode: "http",
      defaultProvider: "mock",
      fallbackProviders: [],
      auth: {
        profilesFile: "/tmp/auth.json",
        cooldownSeconds: 15,
        refreshSkewSeconds: 60,
        syncExternal: false,
        encryption: {
          enabled: false,
          keyEnv: "NODE_AGENT_AUTH_KEY",
          keyFile: "",
          keyCommand: "",
          keychain: { service: "", account: "" }
        },
        providers: {}
      },
      providers: {}
    },
    tools: { policyMode: "prompt", allowTools: [], denyTools: [] },
    sessions: { dir: "/tmp" },
    memory: { dir: "/tmp", indexFile: "/tmp/memory.jsonl" },
    skills: { loadDirs: [], enabled: [], disabled: [] },
    cron: { enabled: false, jobsFile: "/tmp/jobs.json" },
    integrations: { whatsapp: { enabled: false, authDir: "", sessionsFile: "", selfOnly: true } },
    approvals: { file: "/tmp/approvals.json" },
    audit: { file: "/tmp/audit.jsonl" },
    sandbox: { allowedRoots: ["/tmp"], allowExec: false }
  };
}

async function run() {
  const config = createConfig();
  const policy = createToolPolicy(config);
  const registry = new ToolRegistry();
  registry.register(
    {
      name: "echo",
      description: "echo",
      parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }
    },
    async (call) => ({ id: call.id, name: call.name, output: call.input.text })
  );

  const approvals = createApprovalStore({ filePath: "/tmp/approvals.json" });
  const audit = createAuditLogger({ filePath: "/tmp/audit.jsonl" });
  const toolRunner = createToolRunner(registry, policy, approvals, audit, config.sandbox);

  const prompted = await toolRunner.execute({ id: "1", name: "echo", input: { text: "hi" } });
  assert.equal(prompted.isError, true);
  assert.equal((prompted.output as any).error, "approval_required");

  const approvalId = (prompted.output as any).approvalId;
  assert.ok(approvalId);

  const forced = await toolRunner.execute({ id: "2", name: "echo", input: { text: "hi" } }, { forceAllow: true });
  assert.equal(forced.isError ?? false, false);

  const denied = await toolRunner.execute({ id: "3", name: "exec", input: { command: "ls" } }, { forceAllow: true });
  assert.equal((denied.output as any).error, "sandbox_violation");

  console.log("tool-runner tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
