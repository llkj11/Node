import { loadConfig } from "./config/load.js";
import { createLogger } from "./logging/logger.js";
import { createCronStore } from "./cron/store.js";
import { createScheduler } from "./cron/scheduler.js";
import { createMemoryStore } from "./memory/store.js";
import { syncSessionsToMemory } from "./memory/sync.js";
import { createSessionStore } from "./sessions/store.js";
import { createToolPolicy } from "./tools/policy.js";
import { ToolRegistry } from "./tools/registry.js";
import { registerBuiltinTools } from "./tools/builtin.js";
import { createProviderRegistryFromConfig } from "./models/providers.js";
import { createAgentRuntime } from "./agents/runtime.js";
import { createGatewayServer } from "./gateway/server.js";
import { createWhatsAppIntegration } from "./integrations/whatsapp/adapter.js";
import { createApprovalStore } from "./approvals/store.js";
import { createAuditLogger } from "./security/audit-log.js";
import { loadSkills } from "./skills/loader.js";
import { AuthProfileManager } from "./models/auth-profiles.js";
import { createDefaultAuthProviderRegistry } from "./models/auth-provider-registry.js";
import { ensureWorkspace } from "./workspace/index.js";
import { syncWorkspaceMemory } from "./memory/workspace.js";

export async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);
  const workspace = ensureWorkspace(config);
  if (workspace.created || workspace.filesCreated.length) {
    logger.info("workspace initialized", {
      workspaceDir: workspace.workspaceDir,
      created: workspace.created,
      filesCreated: workspace.filesCreated
    });
  }

  const sessionStore = createSessionStore({ sessionsDir: config.sessions.dir });
  const memoryStore = createMemoryStore({ indexFile: config.memory.indexFile });
  const cronStore = createCronStore({ jobsFile: config.cron.jobsFile });
  const scheduler = createScheduler({
    store: cronStore,
    onRun: async (job) => {
      logger.info(`cron job fired: ${job.id}`);
    }
  });

  const toolRegistry = new ToolRegistry();
  const approvals = createApprovalStore({ filePath: config.approvals.file });
  const audit = createAuditLogger({ filePath: config.audit.file });
  const authProviders = createDefaultAuthProviderRegistry();
  for (const [id, template] of Object.entries(config.models.auth.providers ?? {})) {
    authProviders.register({ id, ...template });
  }
  const authManager = new AuthProfileManager(config, authProviders);
  await authManager.syncExternalCredentials();
  registerBuiltinTools({
    registry: toolRegistry,
    memoryStore,
    cronStore,
    scheduler,
    config,
    approvals,
    authManager
  });
  const toolPolicy = createToolPolicy(config);
  const providerRegistry = createProviderRegistryFromConfig(config, toolRegistry, toolPolicy, authManager);
  const runtime = createAgentRuntime(config, sessionStore);
  const runContext = {
    config,
    runtime,
    providerRegistry,
    toolRegistry,
    toolPolicy,
    authManager,
    approvals,
    audit
  };

  const skills = await loadSkills(config.skills.loadDirs, {
    enabled: config.skills.enabled,
    disabled: config.skills.disabled
  });
  logger.info(`skills loaded (${skills.length})`);

  logger.info("node-agent bootstrap complete", {
    agentId: config.agentId,
    sessionsDir: config.sessions.dir,
    memoryIndex: config.memory.indexFile
  });
  logger.info("providers registered", { providers: providerRegistry.list().map((provider) => provider.name) });

  if (config.cron.enabled) {
    await scheduler.start();
  }
  await syncSessionsToMemory({ sessionsDir: config.sessions.dir, memoryStore });
  await syncWorkspaceMemory({ config, memoryStore }).catch(() => undefined);

  if (toolRegistry.list().length > 0 && toolPolicy) {
    logger.info(`tool registry initialized (${toolRegistry.list().length} tools)`);
  }

  const gateway = createGatewayServer({ config, runContext });
  await gateway.start();

  if (config.integrations.whatsapp.enabled) {
    const whatsapp = createWhatsAppIntegration({ config, runContext, logger });
    await whatsapp.start();
  }
}
