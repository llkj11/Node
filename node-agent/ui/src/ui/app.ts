import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";

import { type GatewayBrowserClient, createGatewayClient, fetchJson, putJson } from "./gateway";
import { loadSettings, saveSettings, type UiSettings } from "./storage";
import { resolveTheme, applyTheme, type ThemeMode, type ResolvedTheme } from "./theme";
import { type Tab, TAB_GROUPS, pathForTab, tabFromPath, iconForTab, titleForTab, subtitleForTab, normalizeBasePath } from "./navigation";

declare global {
  interface Window {
    __NODE_AGENT_CONTROL_UI_BASE_PATH__?: string;
    __NODE_AGENT_ASSISTANT_NAME__?: string;
  }
}

type Preset = {
  id: string;
  name: string;
  provider: string;
  model: string;
  fallbacks: Array<{ provider: string; model: string }>;
  isActive?: boolean;
};

type UsageData = {
  sessions: Array<{
    sessionKey: string;
    requests: number;
    totalInput: number;
    totalOutput: number;
  }>;
  total: {
    requests: number;
    totalInput: number;
    totalOutput: number;
  };
};

type SessionStats = {
  enabled: boolean;
  sessionKey?: string;
  messageCount?: number;
  estimatedTokens?: number;
  lastCompactionAt?: number | null;
  compactionCount?: number;
};

type WizardField = {
  id: string;
  label: string;
  type: string;
  options?: Array<{ value: string; label: string; available?: boolean; note?: string }>;
};

type WizardStep = {
  id: string;
  type: "info" | "form" | "summary";
  title: string;
  description?: string;
  options?: Array<{ value: string; label: string; available?: boolean; note?: string }>;
  fields?: WizardField[];
  summary?: Record<string, unknown>;
};

type WizardResponse = {
  sessionId: string;
  done: boolean;
  step?: WizardStep;
  status?: Record<string, unknown>;
  error?: string;
};

@customElement("node-agent-app")
export class NodeAgentApp extends LitElement {
  @state() settings: UiSettings = loadSettings();
  @state() tab: Tab = "chat";
  @state() connected = false;
  @state() theme: ThemeMode = this.settings.theme ?? "system";
  @state() themeResolved: ResolvedTheme = "dark";
  @state() lastError: string | null = null;

  // Chat state
  @state() sessionKey = this.settings.sessionKey;
  @state() chatLoading = false;
  @state() chatSending = false;
  @state() chatMessage = "";
  @state() chatMessages: unknown[] = [];
  @state() chatStream: string | null = null;

  // Presets state
  @state() presetsLoading = false;
  @state() presets: Preset[] = [];
  @state() activePresetId: string | null = null;
  @state() presetsSwitching = false;

  // Usage state
  @state() usageLoading = false;
  @state() usageData: UsageData | null = null;

  // Config state
  @state() configLoading = false;
  @state() configRaw = "{}";
  @state() configSaving = false;

  // Session stats
  @state() sessionStats: SessionStats | null = null;
  @state() sessionStatsLoading = false;
  @state() sessionCompacting = false;

  // Setup wizard state
  @state() wizardSessionId: string | null = null;
  @state() wizardStep: WizardStep | null = null;
  @state() wizardLoading = false;
  @state() wizardDone = false;
  @state() wizardStatus: Record<string, unknown> | null = null;
  @state() wizardFormValues: Record<string, unknown> = {};

  client: GatewayBrowserClient | null = null;
  basePath = "";

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();

    // Resolve base path from injected config
    this.basePath = normalizeBasePath(window.__NODE_AGENT_CONTROL_UI_BASE_PATH__ ?? "");

    // Apply theme
    this.themeResolved = resolveTheme(this.theme);
    applyTheme(this.themeResolved);

    // Parse initial tab from URL
    const tab = tabFromPath(window.location.pathname, this.basePath);
    if (tab) this.tab = tab;

    // Connect to gateway
    this.connectGateway();

    // Handle browser navigation
    window.addEventListener("popstate", this.handlePopState);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("popstate", this.handlePopState);
    this.client?.close();
  }

  private handlePopState = () => {
    const tab = tabFromPath(window.location.pathname, this.basePath);
    if (tab && tab !== this.tab) {
      this.tab = tab;
      this.loadTabData();
    }
  };

  private connectGateway() {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}${this.basePath}/ws`;

    this.client = createGatewayClient(wsUrl);

    this.client.onOpen(() => {
      this.connected = true;
      this.lastError = null;
      this.loadTabData();
    });

    this.client.onClose(() => {
      this.connected = false;
      // Attempt reconnect after 3s
      setTimeout(() => this.connectGateway(), 3000);
    });

    this.client.onMessage((msg) => {
      if (msg.type === "chat.stream") {
        this.chatStream = (this.chatStream ?? "") + msg.text;
      } else if (msg.type === "chat.complete") {
        if (this.chatStream) {
          this.chatMessages = [...this.chatMessages, { role: "assistant", content: this.chatStream }];
        }
        this.chatStream = null;
        this.chatSending = false;
      }
    });
  }

  private async loadTabData() {
    switch (this.tab) {
      case "presets":
        await this.loadPresets();
        break;
      case "usage":
        await this.loadUsage();
        break;
      case "config":
        await this.loadConfig();
        break;
      case "sessions":
        await this.loadSessionStats();
        break;
    }
  }

  private setTab(next: Tab) {
    if (next === this.tab) return;
    this.tab = next;
    const path = pathForTab(next, this.basePath);
    window.history.pushState({}, "", path);
    this.loadTabData();
  }

  private applySettings(next: UiSettings) {
    this.settings = next;
    saveSettings(next);
  }

  private setTheme(mode: ThemeMode) {
    this.theme = mode;
    this.themeResolved = resolveTheme(mode);
    applyTheme(this.themeResolved);
    this.applySettings({ ...this.settings, theme: mode });
  }

  // Chat methods
  private chatWs: WebSocket | null = null;

  private async sendChat() {
    if (!this.chatMessage.trim() || this.chatSending) return;

    const message = this.chatMessage.trim();
    this.chatMessages = [...this.chatMessages, { role: "user", content: message }];
    this.chatMessage = "";
    this.chatSending = true;
    this.chatStream = "";

    // Use WebSocket streaming
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/chat/stream`;

    this.chatWs = new WebSocket(wsUrl);

    this.chatWs.onopen = () => {
      this.chatWs?.send(JSON.stringify({
        messages: [{ role: "user", content: message }],
        sessionKey: this.sessionKey
      }));
    };

    this.chatWs.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        if (data.type === "stream" && data.event) {
          // Handle stream events
          if (data.event.type === "assistant_delta") {
            this.chatStream = (this.chatStream || "") + data.event.delta;
          } else if (data.event.type === "assistant_message") {
            this.chatStream = data.event.text;
          }
        } else if (data.type === "done") {
          // Complete - add final message
          const finalContent = this.chatStream || data.result?.response || "";
          if (finalContent) {
            this.chatMessages = [...this.chatMessages, { role: "assistant", content: finalContent }];
          }
          this.chatStream = null;
          this.chatSending = false;
          this.chatWs?.close();
          this.chatWs = null;
        } else if (data.type === "error") {
          this.lastError = data.error;
          this.chatSending = false;
          this.chatStream = null;
          this.chatWs?.close();
          this.chatWs = null;
        }
      } catch {
        // Ignore parse errors
      }
    };

    this.chatWs.onerror = () => {
      this.lastError = "WebSocket connection failed";
      this.chatSending = false;
      this.chatStream = null;
    };

    this.chatWs.onclose = () => {
      if (this.chatSending) {
        // Unexpected close
        this.chatSending = false;
        if (this.chatStream) {
          // Save partial response
          this.chatMessages = [...this.chatMessages, { role: "assistant", content: this.chatStream }];
        }
        this.chatStream = null;
      }
    };
  }

  private newSession() {
    this.sessionKey = `session_${Date.now()}`;
    this.chatMessages = [];
    this.applySettings({ ...this.settings, sessionKey: this.sessionKey });
  }

  // Presets methods
  private async loadPresets() {
    this.presetsLoading = true;
    try {
      const data = await fetchJson<{ presets: Preset[]; activePreset: string }>(`${this.basePath}/presets`);
      this.presets = data.presets;
      this.activePresetId = data.activePreset;
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.presetsLoading = false;
    }
  }

  private async switchPreset(presetId: string) {
    if (presetId === this.activePresetId || this.presetsSwitching) return;

    this.presetsSwitching = true;
    try {
      await putJson(`${this.basePath}/presets/active`, { preset: presetId });
      this.activePresetId = presetId;
      this.presets = this.presets.map(p => ({ ...p, isActive: p.id === presetId }));
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.presetsSwitching = false;
    }
  }

  // Usage methods
  private async loadUsage() {
    this.usageLoading = true;
    try {
      this.usageData = await fetchJson<UsageData>(`${this.basePath}/usage`);
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.usageLoading = false;
    }
  }

  // Config methods
  private async loadConfig() {
    this.configLoading = true;
    try {
      const data = await fetchJson<{ config: unknown }>(`${this.basePath}/config`);
      this.configRaw = JSON.stringify(data.config, null, 2);
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.configLoading = false;
    }
  }

  private async saveConfig() {
    this.configSaving = true;
    try {
      const config = JSON.parse(this.configRaw);
      await fetch(`${this.basePath}/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config }),
      });
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.configSaving = false;
    }
  }

  // Session stats methods
  private async loadSessionStats() {
    this.sessionStatsLoading = true;
    try {
      this.sessionStats = await fetchJson<SessionStats>(`${this.basePath}/session/stats`);
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.sessionStatsLoading = false;
    }
  }

  private async forceCompact() {
    if (this.sessionCompacting) return;
    this.sessionCompacting = true;
    try {
      await fetch(`${this.basePath}/session/compact`, { method: "POST" });
      await this.loadSessionStats();
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.sessionCompacting = false;
    }
  }

  render() {
    return html`
      <div class="app ${this.themeResolved}">
        <!-- Header -->
        <header class="topbar">
          <div class="topbar__brand">
            <span class="topbar__logo">🔮</span>
            <span class="topbar__title">Node Agent</span>
          </div>
          
          <nav class="topbar__nav">
            ${TAB_GROUPS.map(group => html`
              <div class="topbar__group">
                ${group.tabs.map(tab => html`
                  <button
                    class="topbar__tab ${this.tab === tab ? "active" : ""}"
                    @click=${() => this.setTab(tab as Tab)}
                  >
                    <span class="topbar__tab-icon">${iconForTab(tab as Tab)}</span>
                    <span class="topbar__tab-label">${titleForTab(tab as Tab)}</span>
                  </button>
                `)}
              </div>
            `)}
          </nav>
          
          <div class="topbar__actions">
            <span class="topbar__status ${this.connected ? "connected" : "disconnected"}">
              ${this.connected ? "●" : "○"}
            </span>
            <button class="btn btn--sm" @click=${() => this.setTheme(this.theme === "dark" ? "light" : "dark")}>
              ${this.theme === "dark" ? "☀️" : "🌙"}
            </button>
          </div>
        </header>
        
        <!-- Error banner -->
        ${this.lastError ? html`
          <div class="callout danger" style="margin: 8px;">
            ${this.lastError}
            <button class="btn btn--sm" @click=${() => this.lastError = null}>×</button>
          </div>
        ` : nothing}
        
        <!-- Main content -->
        <main class="main">
          <div class="page-header">
            <h1>${titleForTab(this.tab)}</h1>
            <p class="muted">${subtitleForTab(this.tab)}</p>
          </div>
          
          ${this.renderTabContent()}
        </main>
      </div>
    `;
  }

  private renderTabContent() {
    switch (this.tab) {
      case "chat":
        return this.renderChat();
      case "presets":
        return this.renderPresets();
      case "usage":
        return this.renderUsage();
      case "config":
        return this.renderConfig();
      case "sessions":
        return this.renderSessions();
      case "setup":
        return this.renderSetup();
      default:
        return html`<div>Unknown tab</div>`;
    }
  }

  private renderChat() {
    return html`
      <section class="card chat">
        <div class="chat-thread">
          ${this.chatMessages.map((msg: any) => html`
            <div class="chat-message chat-message--${msg.role}">
              <div class="chat-message__avatar">${msg.role === "user" ? "👤" : "🤖"}</div>
              <div class="chat-message__content">${msg.content}</div>
            </div>
          `)}
          ${this.chatStream ? html`
            <div class="chat-message chat-message--assistant streaming">
              <div class="chat-message__avatar">🤖</div>
              <div class="chat-message__content">${this.chatStream}</div>
            </div>
          ` : nothing}
        </div>
        
        <div class="chat-compose">
          <label class="field chat-compose__field">
            <span>Message</span>
            <textarea
              .value=${this.chatMessage}
              ?disabled=${!this.connected}
              @keydown=${(e: KeyboardEvent) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          this.sendChat();
        }
      }}
              @input=${(e: Event) => this.chatMessage = (e.target as HTMLTextAreaElement).value}
              placeholder="Type a message... (Enter to send)"
            ></textarea>
          </label>
          <div class="chat-compose__actions">
            <input
              class="input input--sm"
              .value=${this.sessionKey}
              @input=${(e: Event) => this.sessionKey = (e.target as HTMLInputElement).value}
              placeholder="Session key"
              style="width: 150px;"
            />
            <button class="btn" ?disabled=${!this.connected} @click=${() => this.newSession()}>
              New Session
            </button>
            <button class="btn primary" ?disabled=${!this.connected || this.chatSending} @click=${() => this.sendChat()}>
              ${this.chatSending ? "Sending..." : "Send"}
            </button>
          </div>
        </div>
      </section>
    `;
  }

  private renderPresets() {
    if (this.presetsLoading) {
      return html`<div class="loading">Loading presets...</div>`;
    }

    return html`
      <section class="card">
        <h2>Model Presets</h2>
        <p class="muted">Select a preset to switch your model configuration.</p>
        
        <div class="presets-grid">
          ${this.presets.map(preset => html`
            <div class="preset-card ${preset.id === this.activePresetId ? "active" : ""}" 
                 @click=${() => this.switchPreset(preset.id)}>
              <div class="preset-card__header">
                <span class="preset-card__name">${preset.name}</span>
                ${preset.id === this.activePresetId ? html`<span class="pill pill--ok">Active</span>` : nothing}
              </div>
              <div class="preset-card__main">
                <span class="preset-card__provider">${preset.provider}</span>
                <span class="preset-card__model">${preset.model}</span>
              </div>
              ${preset.fallbacks?.length ? html`
                <div class="preset-card__fallbacks">
                  <span class="label">Fallbacks:</span>
                  ${preset.fallbacks.map(fb => html`
                    <span class="preset-card__fallback">${fb.provider}/${fb.model}</span>
                  `)}
                </div>
              ` : nothing}
            </div>
          `)}
        </div>
        
        <button class="btn" style="margin-top: 16px;" @click=${() => this.loadPresets()}>
          Refresh
        </button>
      </section>
    `;
  }

  private renderUsage() {
    if (this.usageLoading) {
      return html`<div class="loading">Loading usage data...</div>`;
    }

    if (!this.usageData) {
      return html`
        <section class="card">
          <p>No usage data available.</p>
          <button class="btn" @click=${() => this.loadUsage()}>Load Usage</button>
        </section>
      `;
    }

    const formatNum = (n: number) => n.toLocaleString();

    return html`
      <section class="card">
        <h2>Total Usage</h2>
        <div class="usage-stats">
          <div class="usage-stat">
            <span class="usage-stat__value">${formatNum(this.usageData.total.requests)}</span>
            <span class="usage-stat__label">Requests</span>
          </div>
          <div class="usage-stat">
            <span class="usage-stat__value">${formatNum(this.usageData.total.totalInput)}</span>
            <span class="usage-stat__label">Input Tokens</span>
          </div>
          <div class="usage-stat">
            <span class="usage-stat__value">${formatNum(this.usageData.total.totalOutput)}</span>
            <span class="usage-stat__label">Output Tokens</span>
          </div>
        </div>
      </section>
      
      <section class="card">
        <h2>Sessions</h2>
        <table class="table">
          <thead>
            <tr>
              <th>Session</th>
              <th>Requests</th>
              <th>Input</th>
              <th>Output</th>
            </tr>
          </thead>
          <tbody>
            ${this.usageData.sessions.map(s => html`
              <tr>
                <td><code>${s.sessionKey}</code></td>
                <td>${formatNum(s.requests)}</td>
                <td>${formatNum(s.totalInput)}</td>
                <td>${formatNum(s.totalOutput)}</td>
              </tr>
            `)}
          </tbody>
        </table>
        
        <button class="btn" style="margin-top: 16px;" @click=${() => this.loadUsage()}>
          Refresh
        </button>
      </section>
    `;
  }

  private renderConfig() {
    return html`
      <section class="card">
        <h2>Configuration</h2>
        <p class="muted">Edit the raw JSON configuration.</p>
        
        <label class="field">
          <span>Config JSON</span>
          <textarea
            style="min-height: 400px; font-family: monospace;"
            .value=${this.configRaw}
            @input=${(e: Event) => this.configRaw = (e.target as HTMLTextAreaElement).value}
            ?disabled=${this.configLoading}
          ></textarea>
        </label>
        
        <div class="actions" style="margin-top: 16px;">
          <button class="btn" ?disabled=${this.configLoading} @click=${() => this.loadConfig()}>
            ${this.configLoading ? "Loading..." : "Reload"}
          </button>
          <button class="btn primary" ?disabled=${this.configSaving} @click=${() => this.saveConfig()}>
            ${this.configSaving ? "Saving..." : "Save"}
          </button>
        </div>
      </section>
    `;
  }

  private renderSessions() {
    if (this.sessionStatsLoading) {
      return html`<div class="loading">Loading session stats...</div>`;
    }

    const formatNum = (n: number) => n.toLocaleString();
    const formatDate = (ts: number | null | undefined) => {
      if (!ts) return "Never";
      return new Date(ts).toLocaleString();
    };

    if (!this.sessionStats?.enabled) {
      return html`
        <section class="card">
          <h2>Sessions</h2>
          <p class="muted">Shared session is not enabled.</p>
          <p>Enable <code>sessions.sharedSession</code> in config to use a single session for all inputs.</p>
        </section>
      `;
    }

    return html`
      <section class="card">
        <h2>Shared Session</h2>
        <p class="muted">Single session shared across WhatsApp and UI.</p>
        
        <div class="usage-stats">
          <div class="usage-stat">
            <span class="usage-stat__value">${formatNum(this.sessionStats.messageCount ?? 0)}</span>
            <span class="usage-stat__label">Messages</span>
          </div>
          <div class="usage-stat">
            <span class="usage-stat__value">${formatNum(this.sessionStats.estimatedTokens ?? 0)}</span>
            <span class="usage-stat__label">Est. Tokens</span>
          </div>
          <div class="usage-stat">
            <span class="usage-stat__value">${this.sessionStats.compactionCount ?? 0}</span>
            <span class="usage-stat__label">Compactions</span>
          </div>
        </div>
        
        <div style="margin-top: 16px;">
          <p><strong>Session Key:</strong> <code>${this.sessionStats.sessionKey}</code></p>
          <p><strong>Last Compaction:</strong> ${formatDate(this.sessionStats.lastCompactionAt)}</p>
        </div>
        
        <div class="actions" style="margin-top: 16px;">
          <button class="btn" @click=${() => this.loadSessionStats()}>
            Refresh
          </button>
          <button 
            class="btn" 
            ?disabled=${this.sessionCompacting}
            @click=${() => this.forceCompact()}
          >
            ${this.sessionCompacting ? "Compacting..." : "Force Compact"}
          </button>
        </div>
      </section>
    `;
  }

  // Wizard methods
  private async startWizard() {
    this.wizardLoading = true;
    this.wizardDone = false;
    this.wizardStatus = null;
    this.wizardFormValues = {};

    try {
      const res = await fetch(`${this.basePath}/wizard/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      const data = await res.json() as WizardResponse;

      this.wizardSessionId = data.sessionId;
      if (data.done) {
        this.wizardDone = true;
        this.wizardStatus = data.status ?? null;
        this.wizardStep = null;
      } else {
        this.wizardStep = data.step ?? null;
      }
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.wizardLoading = false;
    }
  }

  private async wizardNext() {
    if (!this.wizardSessionId) return;

    this.wizardLoading = true;
    try {
      const res = await fetch(`${this.basePath}/wizard/next`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: this.wizardSessionId,
          answer: this.wizardStep?.id ? {
            stepId: this.wizardStep.id,
            value: this.wizardFormValues
          } : undefined
        })
      });
      const data = await res.json() as WizardResponse;

      if (data.done) {
        this.wizardDone = true;
        this.wizardStatus = data.status ?? null;
        this.wizardStep = null;
        this.wizardSessionId = null;
      } else {
        this.wizardStep = data.step ?? null;
        this.wizardFormValues = {};
      }
    } catch (err) {
      this.lastError = String(err);
    } finally {
      this.wizardLoading = false;
    }
  }

  private async cancelWizard() {
    if (!this.wizardSessionId) return;

    try {
      await fetch(`${this.basePath}/wizard/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: this.wizardSessionId })
      });
    } catch {
      // Ignore errors on cancel
    }

    this.wizardSessionId = null;
    this.wizardStep = null;
    this.wizardDone = false;
    this.wizardStatus = null;
    this.wizardFormValues = {};
  }

  private renderSetup() {
    // If wizard is done, show completion
    if (this.wizardDone && this.wizardStatus) {
      return html`
        <section class="card">
          <h2>✅ Setup Complete</h2>
          <p class="muted">Your agent is configured and ready to use.</p>
          
          <div style="margin-top: 16px;">
            <p><strong>Config Path:</strong> <code>${this.wizardStatus.configPath || "default"}</code></p>
            <p><strong>Config Updated:</strong> ${this.wizardStatus.configUpdated ? "Yes" : "No"}</p>
            ${this.wizardStatus.selectedProvider ? html`
              <p><strong>Default Provider:</strong> <code>${this.wizardStatus.selectedProvider}</code></p>
            ` : nothing}
            ${this.wizardStatus.selectedModel ? html`
              <p><strong>Default Model:</strong> <code>${this.wizardStatus.selectedModel}</code></p>
            ` : nothing}
            ${Array.isArray(this.wizardStatus.enabledSkills) && this.wizardStatus.enabledSkills.length > 0 ? html`
              <p><strong>Enabled Skills:</strong> ${(this.wizardStatus.enabledSkills as string[]).join(", ")}</p>
            ` : nothing}
            ${Array.isArray(this.wizardStatus.profiles) && this.wizardStatus.profiles.length > 0 ? html`
              <p><strong>Active Profiles:</strong></p>
              <ul>
                ${(this.wizardStatus.profiles as Array<{ id: string; provider: string; type: string }>).map(p => html`
                  <li><code>${p.provider}</code> - ${p.type} (${p.id})</li>
                `)}
              </ul>
            ` : html`<p class="muted">No OAuth profiles configured.</p>`}
          </div>
          
          <div class="actions" style="margin-top: 16px;">
            <button class="btn primary" @click=${() => { this.wizardDone = false; this.wizardStatus = null; }}>
              Run Again
            </button>
          </div>
        </section>
      `;
    }

    // If no wizard session, show start button
    if (!this.wizardSessionId || !this.wizardStep) {
      return html`
        <section class="card">
          <h2>🧙 Setup Wizard</h2>
          <p class="muted">Configure providers, models, and skills for your agent.</p>
          
          <div style="margin-top: 16px;">
            <p>This wizard will:</p>
            <ul>
              <li>Sync OAuth tokens from Claude CLI, Codex CLI, and gcloud</li>
              <li>Let you pick a default provider and fallbacks</li>
              <li>Select a default model from the catalog</li>
              <li>Enable or disable available skills</li>
              <li>Save settings to your config file</li>
            </ul>
          </div>
          
          <div class="actions" style="margin-top: 16px;">
            <button 
              class="btn primary" 
              ?disabled=${this.wizardLoading}
              @click=${() => this.startWizard()}
            >
              ${this.wizardLoading ? "Starting..." : "Start Setup"}
            </button>
          </div>
        </section>
      `;
    }

    // Render current step
    return this.renderWizardStep();
  }

  private renderWizardStep() {
    const step = this.wizardStep!;

    return html`
      <section class="card">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <h2>${step.title}</h2>
          <button class="btn btn--sm" @click=${() => this.cancelWizard()}>Cancel</button>
        </div>
        ${step.description ? html`<p class="muted">${step.description}</p>` : nothing}
        
        <div style="margin-top: 16px;">
          ${step.type === "info" ? this.renderWizardInfo(step) : nothing}
          ${step.type === "form" ? this.renderWizardForm(step) : nothing}
          ${step.type === "summary" ? this.renderWizardSummary(step) : nothing}
        </div>
        
        <div class="actions" style="margin-top: 16px;">
          <button 
            class="btn primary" 
            ?disabled=${this.wizardLoading}
            @click=${() => this.wizardNext()}
          >
            ${this.wizardLoading ? "Processing..." : step.type === "summary" ? "Finish" : "Next"}
          </button>
        </div>
      </section>
    `;
  }

  private renderWizardInfo(step: WizardStep) {
    const summary = step.summary ?? {};
    const profiles = Array.isArray(summary.profiles) ? summary.profiles as Array<{ id: string; provider: string; type: string; label?: string }> : [];
    const updated = Array.isArray(summary.updated) ? summary.updated as string[] : [];
    const skipped = Array.isArray(summary.skipped) ? summary.skipped as string[] : [];

    return html`
      <div class="wizard-info">
        ${updated.length > 0 ? html`
          <div class="callout success" style="margin-bottom: 12px;">
            <strong>Synced:</strong> ${updated.join(", ")}
          </div>
        ` : nothing}
        
        ${skipped.length > 0 ? html`
          <div class="callout" style="margin-bottom: 12px;">
            <strong>Skipped:</strong> ${skipped.join(", ")}
          </div>
        ` : nothing}
        
        ${profiles.length > 0 ? html`
          <h3>Available Profiles</h3>
          <table class="table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>Type</th>
                <th>ID</th>
              </tr>
            </thead>
            <tbody>
              ${profiles.map(p => html`
                <tr>
                  <td><strong>${p.provider}</strong></td>
                  <td>${p.type}</td>
                  <td><code>${p.id.slice(0, 8)}...</code></td>
                </tr>
              `)}
            </tbody>
          </table>
        ` : html`
          <p class="muted">No OAuth profiles found. Log in with a CLI first:</p>
          <pre style="background: var(--bg-secondary); padding: 12px; border-radius: 8px;">
# Claude CLI
claude auth login

# Codex CLI (OpenAI)
codex auth login

# Google Cloud
gcloud auth login
          </pre>
        `}
      </div>
    `;
  }

  private renderWizardForm(step: WizardStep) {
    const fields = step.fields ?? [];

    return html`
      <div class="wizard-form">
        ${fields.map(field => html`
          <label class="field" style="margin-bottom: 16px;">
            <span>${field.label}</span>
            ${field.type === "select" ? html`
              <select 
                class="input"
                @change=${(e: Event) => {
          this.wizardFormValues = {
            ...this.wizardFormValues,
            [field.id]: (e.target as HTMLSelectElement).value
          };
        }}
              >
                <option value="">Select...</option>
                ${(field.options ?? []).map(opt => html`
                  <option 
                    value=${opt.value} 
                    ?disabled=${opt.available === false}
                  >
                    ${opt.label}${opt.available === false ? " (not available)" : ""}
                  </option>
                `)}
              </select>
              ${field.options?.find(o => o.note) ? html`
                <small class="muted">${field.options.find(o => o.note)?.note}</small>
              ` : nothing}
            ` : nothing}
            ${field.type === "multi-select" ? html`
              <div class="checkbox-group">
                ${(field.options ?? []).map(opt => html`
                  <label class="checkbox-label" style="display: flex; align-items: center; gap: 8px; margin: 4px 0;">
                    <input 
                      type="checkbox" 
                      .value=${opt.value}
                      ?disabled=${opt.available === false}
                      @change=${(e: Event) => {
            const checked = (e.target as HTMLInputElement).checked;
            const current = (this.wizardFormValues[field.id] as string[]) ?? [];
            this.wizardFormValues = {
              ...this.wizardFormValues,
              [field.id]: checked
                ? [...current, opt.value]
                : current.filter(v => v !== opt.value)
            };
          }}
                    />
                    ${opt.label}${opt.available === false ? " (not available)" : ""}
                  </label>
                `)}
              </div>
            ` : nothing}
          </label>
        `)}
      </div>
    `;
  }

  private renderWizardSummary(step: WizardStep) {
    const summary = step.summary ?? {};

    return html`
      <div class="wizard-summary">
        <div class="callout success">
          <strong>Configuration complete!</strong>
          ${summary.configUpdated ? html`<p>Config file has been updated.</p>` : nothing}
        </div>
        
        ${summary.configPath ? html`
          <p style="margin-top: 12px;">
            <strong>Config:</strong> <code>${summary.configPath}</code>
          </p>
        ` : nothing}
        
        <p class="muted" style="margin-top: 12px;">
          Restart the agent to apply any configuration changes.
        </p>
      </div>
    `;
  }
}
