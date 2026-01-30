import type { ModelProvider, ModelRunParams, ModelRunResult } from "../types.js";

export function createMockProvider(): ModelProvider {
  return {
    name: "mock",
    async run(params: ModelRunParams): Promise<ModelRunResult> {
      const lastUser = [...params.messages].reverse().find((msg) => msg.role === "user");
      const reply = lastUser?.content
        ? `mock provider: received '${trimMessage(lastUser.content)}'`
        : "mock provider: no user message";
      return { text: reply };
    }
  };
}

function trimMessage(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 140) return trimmed;
  return `${trimmed.slice(0, 137)}...`;
}
