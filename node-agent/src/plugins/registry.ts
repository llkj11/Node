import type { Plugin } from "./types.js";

export class PluginRegistry {
  private readonly plugins = new Map<string, Plugin>();

  register(plugin: Plugin): void {
    this.plugins.set(plugin.id, plugin);
  }

  list(): Plugin[] {
    return Array.from(this.plugins.values());
  }
}
