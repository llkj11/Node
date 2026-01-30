export function renderPortal(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Node Agent Gateway</title>
    <style>
      body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: #0f1216; color: #e6e8eb; margin: 0; }
      header { padding: 16px 20px; border-bottom: 1px solid #232832; display: flex; gap: 16px; align-items: center; }
      main { padding: 20px; display: grid; gap: 20px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }
      section { background: #151a22; padding: 16px; border-radius: 12px; border: 1px solid #232832; }
      h2 { margin: 0 0 8px; font-size: 16px; }
      label { font-size: 12px; color: #a8b0bd; display: block; margin-bottom: 6px; }
      input, textarea, button, select { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 6px; border: 1px solid #2c3340; background: #0f1216; color: #e6e8eb; }
      button { cursor: pointer; background: #2f6ff6; border: none; margin-top: 8px; }
      pre { white-space: pre-wrap; background: #0f1216; padding: 10px; border-radius: 6px; border: 1px solid #2c3340; font-size: 12px; }
      .stack { display: grid; gap: 10px; }
    </style>
  </head>
  <body>
    <header>
      <strong>Node Agent Gateway</strong>
      <div style="margin-left:auto; min-width: 220px;">
        <label for="token">Gateway token</label>
        <input id="token" placeholder="Bearer token" />
      </div>
    </header>
    <main>
      <section>
        <h2>Status</h2>
        <div class="stack">
          <button onclick="checkStatus()">Check /health</button>
          <pre id="statusOut">—</pre>
        </div>
      </section>
      <section>
        <h2>Chat</h2>
        <div class="stack">
          <label for="sessionKey">Session key</label>
          <input id="sessionKey" placeholder="default or whatsapp:..." />
          <label for="message">Message</label>
          <textarea id="message" rows="4"></textarea>
          <button onclick="sendChat()">Send</button>
          <pre id="chatOut">—</pre>
        </div>
      </section>
      <section>
        <h2>Memory Search</h2>
        <div class="stack">
          <label for="memoryQuery">Query</label>
          <input id="memoryQuery" />
          <button onclick="memorySearch()">Search</button>
          <pre id="memoryOut">—</pre>
        </div>
      </section>
      <section>
        <h2>Config</h2>
        <div class="stack">
          <button onclick="loadConfig()">Load config</button>
          <textarea id="configText" rows="10"></textarea>
          <button onclick="saveConfig()">Save config</button>
          <pre id="configOut">—</pre>
        </div>
      </section>
      <section>
        <h2>Wizard</h2>
        <div class="stack">
          <button onclick="wizardStart()">Start wizard</button>
          <label for="wizardAnswer">Answer JSON</label>
          <textarea id="wizardAnswer" rows="4" placeholder='{"stepId":"provider_select","value":{"defaultProvider":"anthropic"}}'></textarea>
          <button onclick="wizardNext()">Next</button>
          <button onclick="wizardStatus()">Status</button>
          <button onclick="wizardCancel()">Cancel</button>
          <pre id="wizardOut">—</pre>
        </div>
      </section>
    </main>
    <script>
      const tokenInput = document.getElementById("token");
      const params = new URLSearchParams(window.location.search);
      const tokenFromUrl = params.get("token");
      if (tokenFromUrl) {
        localStorage.setItem("node-agent-token", tokenFromUrl);
      }
      tokenInput.value = localStorage.getItem("node-agent-token") || "";
      tokenInput.addEventListener("input", () => {
        localStorage.setItem("node-agent-token", tokenInput.value || "");
      });

      function authHeaders() {
        const token = tokenInput.value.trim();
        if (!token) return {};
        return { Authorization: token.startsWith("Bearer ") ? token : "Bearer " + token };
      }

      async function checkStatus() {
        const res = await fetch("/health", { headers: authHeaders() });
        const body = await res.json().catch(() => ({}));
        document.getElementById("statusOut").textContent = JSON.stringify({ status: res.status, body }, null, 2);
      }

      async function sendChat() {
        const message = document.getElementById("message").value.trim();
        const sessionKey = document.getElementById("sessionKey").value.trim();
        if (!message) return;
        const payload = { messages: [{ role: "user", content: message }], sessionKey: sessionKey || undefined };
        const res = await fetch("/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify(payload)
        });
        const body = await res.json().catch(() => ({}));
        document.getElementById("chatOut").textContent = JSON.stringify(body, null, 2);
      }

      async function memorySearch() {
        const query = document.getElementById("memoryQuery").value.trim();
        if (!query) return;
        const res = await fetch("/tools/invoke", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ name: "memory_search", input: { query } })
        });
        const body = await res.json().catch(() => ({}));
        document.getElementById("memoryOut").textContent = JSON.stringify(body, null, 2);
      }

      async function loadConfig() {
        const res = await fetch("/config", { headers: authHeaders() });
        const body = await res.json().catch(() => ({}));
        document.getElementById("configText").value = JSON.stringify(body.config ?? {}, null, 2);
        document.getElementById("configOut").textContent = JSON.stringify(body, null, 2);
      }

      async function saveConfig() {
        let configObj = {};
        try {
          configObj = JSON.parse(document.getElementById("configText").value);
        } catch (err) {
          document.getElementById("configOut").textContent = "Invalid JSON";
          return;
        }
        const res = await fetch("/config", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ config: configObj })
        });
        const body = await res.json().catch(() => ({}));
        document.getElementById("configOut").textContent = JSON.stringify(body, null, 2);
      }

      let wizardSession = null;

      async function wizardStart() {
        const res = await fetch("/wizard/start", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: "{}"
        });
        const body = await res.json().catch(() => ({}));
        wizardSession = body.sessionId || null;
        document.getElementById("wizardOut").textContent = JSON.stringify(body, null, 2);
      }

      async function wizardNext() {
        if (!wizardSession) {
          document.getElementById("wizardOut").textContent = "Start wizard first.";
          return;
        }
        let answer = null;
        const raw = document.getElementById("wizardAnswer").value.trim();
        if (raw) {
          try {
            answer = JSON.parse(raw);
          } catch {
            document.getElementById("wizardOut").textContent = "Invalid JSON for answer.";
            return;
          }
        }
        const res = await fetch("/wizard/next", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ sessionId: wizardSession, answer: answer || undefined })
        });
        const body = await res.json().catch(() => ({}));
        document.getElementById("wizardOut").textContent = JSON.stringify(body, null, 2);
      }

      async function wizardStatus() {
        if (!wizardSession) {
          document.getElementById("wizardOut").textContent = "Start wizard first.";
          return;
        }
        const res = await fetch("/wizard/status", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ sessionId: wizardSession })
        });
        const body = await res.json().catch(() => ({}));
        document.getElementById("wizardOut").textContent = JSON.stringify(body, null, 2);
      }

      async function wizardCancel() {
        if (!wizardSession) {
          document.getElementById("wizardOut").textContent = "Start wizard first.";
          return;
        }
        const res = await fetch("/wizard/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ sessionId: wizardSession })
        });
        const body = await res.json().catch(() => ({}));
        wizardSession = null;
        document.getElementById("wizardOut").textContent = JSON.stringify(body, null, 2);
      }

      if (params.get("wizard") === "1") {
        wizardStart();
      }
    </script>
  </body>
</html>`;
}
