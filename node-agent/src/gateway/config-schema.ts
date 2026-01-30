export type ConfigSchemaResponse = {
  schema: Record<string, unknown>;
  uiHints: Record<string, unknown>;
  version: string;
  generatedAt: string;
};

export function buildConfigSchema(): ConfigSchemaResponse {
  const schema = {
    type: "object",
    properties: {
      agent: {
        type: "object",
        properties: {
          workspaceDir: { type: "string" }
        }
      },
      gateway: {
        type: "object",
        properties: {
          host: { type: "string" },
          port: { type: "number" },
          auth: {
            type: "object",
            properties: {
              mode: { type: "string", enum: ["none", "token"] },
              token: { type: "string" }
            }
          }
        }
      },
      models: {
        type: "object",
        properties: {
          defaultProvider: { type: "string" },
          fallbackProviders: { type: "array", items: { type: "string" } },
          auth: {
            type: "object",
            properties: {
              profilesFile: { type: "string" },
              cooldownSeconds: { type: "number" },
              refreshSkewSeconds: { type: "number" },
              syncExternal: { type: "boolean" }
            }
          }
        }
      }
    }
  };

  const uiHints = {
    "agent.workspaceDir": { label: "Workspace directory" },
    "gateway.host": { label: "Gateway host" },
    "gateway.port": { label: "Gateway port" },
    "gateway.auth.mode": { label: "Gateway auth mode" },
    "gateway.auth.token": { label: "Gateway token", sensitive: true },
    "models.defaultProvider": { label: "Default provider" },
    "models.fallbackProviders": { label: "Fallback providers" },
    "models.auth.profilesFile": { label: "Auth profiles file" },
    "models.auth.syncExternal": { label: "Sync external OAuth logins" }
  };

  return {
    schema,
    uiHints,
    version: "1",
    generatedAt: new Date().toISOString()
  };
}
