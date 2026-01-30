#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, execSync } from "node:child_process";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { bootstrap } from "./bootstrap.js";
import { loadConfig } from "./config/load.js";
import { expandHome } from "./utils/config.js";

type CommandHandler = (args: string[]) => Promise<void> | void;

const commands: Record<string, CommandHandler> = {
  gateway: handleGateway,
  wizard: handleWizard
};

const [, , command, ...rest] = process.argv;

// Wrap in async IIFE to allow top-level returns
(async () => {
  if (!command) {
    try {
      await handleGateway(["run", "--open", "--wizard"]);
    } catch (err) {
      console.error("[node-agent] command failed", err);
      process.exitCode = 1;
    }
    return;
  }

  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    process.exit(0);
  }

  const handler = commands[command];
  if (!handler) {
    console.error(`[node-agent] Unknown command: ${command}`);
    printHelp();
    process.exit(1);
  }

  try {
    await handler(rest);
  } catch (err) {
    console.error("[node-agent] command failed", err);
    process.exitCode = 1;
  }
})();

async function handleGateway(args: string[]): Promise<void> {
  const sub = args[0] ?? "run";
  const options = parseOptions(args.slice(1));

  if (sub === "run") {
    await bootstrap();
    if (options.open === "true") {
      openPortal(options.wizard === "true");
    }
    if (options.wizard === "true") {
      await startWizard().catch(() => undefined);
    }
    return;
  }

  if (sub === "status") {
    const status = await getGatewayStatus(options);
    console.log(JSON.stringify(status, null, 2));
    return;
  }

  if (sub === "install") {
    const installed = installService();
    console.log(JSON.stringify(installed, null, 2));
    return;
  }

  if (sub === "start") {
    const result = startService();
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (sub === "stop") {
    const result = stopService();
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (sub === "restart") {
    const result = restartService();
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (sub === "uninstall") {
    const result = uninstallService();
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (sub === "logs") {
    await logsService(options);
    return;
  }

  if (sub === "health") {
    const result = await healthCheck(options);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
    return;
  }

  console.error(`[node-agent] Unknown gateway subcommand: ${sub}`);
  printHelp();
  process.exit(1);
}

async function handleWizard(args: string[]): Promise<void> {
  const options = parseOptions(args);
  const config = loadConfig();
  const url = options.url ?? `http://${config.gateway.host}:${config.gateway.port}`;
  const token = options.token ?? config.gateway.auth.token;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.gateway.auth.mode === "token" && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const ok = await pingGateway(url, headers);
  if (!ok) {
    console.error("[node-agent] gateway not reachable. Run `node-agent` or `node-agent gateway run` first.");
    process.exit(1);
  }

  const startRes = await fetch(`${url}/wizard/start`, { method: "POST", headers, body: "{}" });
  const start = await startRes.json().catch(() => ({}));
  if (!start.sessionId) {
    console.error("[node-agent] wizard start failed");
    console.log(JSON.stringify(start, null, 2));
    return;
  }
  await runWizardLoop(url, headers, start.sessionId, start);
}

function printHelp(): void {
  console.log(`node-agent

Usage:
  node-agent gateway run [--open] [--wizard] [--tailscale <off|serve|funnel>]
  node-agent gateway status [--url http://127.0.0.1:18789] [--token <token>] [--deep]
  node-agent gateway install
  node-agent gateway start
  node-agent gateway stop
  node-agent gateway restart
  node-agent gateway uninstall
  node-agent gateway logs [--lines <n>] [--follow]
  node-agent gateway health [--url http://127.0.0.1:18789] [--token <token>]
  node-agent remote tunnel <ssh-target> [--remote-port <port>] [--identity <key>]
  node-agent remote tailscale [--port <port>] [--mode <serve|funnel>]
  node-agent remote status
  node-agent wizard [--url http://127.0.0.1:18789] [--token <token>]
`);
}

function parseOptions(args: string[]): Record<string, string> {
  const options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const value = args[i + 1];
    if (value && !value.startsWith("--")) {
      options[key] = value;
      i += 1;
    } else {
      options[key] = "true";
    }
  }
  return options;
}

function openPortal(openWizard = false): void {
  const config = loadConfig();
  const token = config.gateway.auth.token ? `token=${config.gateway.auth.token}` : "";
  const wizard = openWizard ? "wizard=1" : "";
  const query = [token, wizard].filter(Boolean).join("&");
  const url = `http://${config.gateway.host}:${config.gateway.port}/portal${query ? `?${query}` : ""}`;
  const platform = process.platform;
  if (platform === "darwin") {
    spawn("open", [url], { stdio: "ignore", detached: true }).unref();
    return;
  }
  if (platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
    return;
  }
  spawn("xdg-open", [url], { stdio: "ignore", detached: true }).unref();
}

async function startWizard(): Promise<void> {
  const config = loadConfig();
  const url = `http://${config.gateway.host}:${config.gateway.port}`;
  const token = config.gateway.auth.token;
  await waitForGateway(url, token);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.gateway.auth.mode === "token" && token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${url}/wizard/start`, { method: "POST", headers, body: "{}" });
  const body = await res.json().catch(() => ({}));
  console.log(JSON.stringify(body, null, 2));
}

async function runWizardLoop(
  url: string,
  headers: Record<string, string>,
  sessionId: string,
  first: any
): Promise<void> {
  let current = first;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      if (current.done) {
        console.log(JSON.stringify(current.status ?? current, null, 2));
        break;
      }
      const step = current.step;
      if (!step) {
        console.log(JSON.stringify(current, null, 2));
        break;
      }
      renderStep(step);
      let answer: any = undefined;
      if (step.type === "form") {
        answer = await promptForForm(rl, step);
      } else {
        await rl.question("Press Enter to continue...");
      }
      const nextRes = await fetch(`${url}/wizard/next`, {
        method: "POST",
        headers,
        body: JSON.stringify({ sessionId, answer: answer ? { stepId: step.id, value: answer } : undefined })
      });
      current = await nextRes.json().catch(() => ({}));
    }
  } finally {
    rl.close();
  }
}

function renderStep(step: any): void {
  console.log(`\n== ${step.title ?? step.id} ==`);
  if (step.description) console.log(step.description);
  if (step.summary) console.log(JSON.stringify(step.summary, null, 2));
  if (Array.isArray(step.options)) {
    console.log("Options:");
    step.options.forEach((opt: any, idx: number) => {
      const label = opt.label ?? opt.value ?? String(opt);
      const available = opt.available === false ? " (unavailable)" : "";
      console.log(`  [${idx + 1}] ${label}${available}`);
    });
  }
}

async function promptForForm(rl: readline.Interface, step: any): Promise<Record<string, unknown>> {
  const output: Record<string, unknown> = {};
  if (!Array.isArray(step.fields)) {
    const raw = await rl.question("Enter JSON for this step (or blank to skip): ");
    if (!raw.trim()) return output;
    try {
      return JSON.parse(raw);
    } catch {
      return output;
    }
  }

  for (const field of step.fields) {
    const label = field.label ?? field.id ?? "value";
    if (field.type === "multi-select") {
      const raw = await rl.question(`${label} (comma-separated or blank): `);
      const values = raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      output[field.id ?? "value"] = values;
    } else if (field.type === "select") {
      const raw = await rl.question(`${label} (enter value): `);
      if (raw.trim()) output[field.id ?? "value"] = raw.trim();
    } else {
      const raw = await rl.question(`${label}: `);
      if (raw.trim()) output[field.id ?? "value"] = raw.trim();
    }
  }
  return output;
}

async function waitForGateway(url: string, token?: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const res = await fetch(`${url}/health`, { headers });
      if (res.ok) return;
    } catch {
      // ignore
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function pingGateway(url: string, headers: Record<string, string>): Promise<boolean> {
  try {
    const res = await fetch(`${url}/health`, { headers });
    return res.ok;
  } catch {
    return false;
  }
}

async function getGatewayStatus(options: Record<string, string>): Promise<Record<string, unknown>> {
  const config = loadConfig();
  const url = options.url ?? `http://${config.gateway.host}:${config.gateway.port}`;
  const token = options.token ?? config.gateway.auth.token;
  const headers: Record<string, string> = {};
  if (config.gateway.auth.mode === "token" && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const statusRes = await fetch(`${url}/status`, { headers });
    if (statusRes.ok) {
      const body = await statusRes.json().catch(() => ({}));
      return { ok: true, status: statusRes.status, body, url };
    }
    const res = await fetch(`${url}/health`, { headers });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body, url };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      url
    };
  }
}

function installService(): Record<string, unknown> {
  const config = loadConfig();
  const root = resolveProjectRoot();
  const configPath = resolveConfigPath();
  const distEntry = path.join(root, "dist", "index.js");
  if (!fs.existsSync(distEntry)) {
    return { installed: false, error: "dist_missing", hint: "run npm run build first" };
  }
  if (isSystemdAvailable()) {
    const servicePath = systemdServicePath(config.agentId);
    const serviceContent = buildSystemdService(config.agentId, root, configPath);
    ensureDir(path.dirname(servicePath));
    fs.writeFileSync(servicePath, serviceContent, "utf8");
    runCommand("systemctl --user daemon-reload");
    runCommand(`systemctl --user enable --now ${path.basename(servicePath)}`);
    return { installed: true, type: "systemd", servicePath };
  }
  if (isLaunchdAvailable()) {
    const plistPath = launchdServicePath(config.agentId);
    const plistContent = buildLaunchdPlist(config.agentId, root, configPath);
    ensureDir(path.dirname(plistPath));
    fs.writeFileSync(plistPath, plistContent, "utf8");
    runCommand(`launchctl load -w "${plistPath}"`);
    return { installed: true, type: "launchd", plistPath };
  }
  return { installed: false, error: "no_service_manager" };
}

function startService(): Record<string, unknown> {
  const config = loadConfig();
  if (isSystemdAvailable()) {
    const service = path.basename(systemdServicePath(config.agentId));
    runCommand(`systemctl --user start ${service}`);
    return { started: true, type: "systemd", service };
  }
  if (isLaunchdAvailable()) {
    const plistPath = launchdServicePath(config.agentId);
    runCommand(`launchctl start ${launchdLabel(config.agentId)}`);
    return { started: true, type: "launchd", plistPath };
  }
  return startPidDaemon();
}

function stopService(): Record<string, unknown> {
  const config = loadConfig();
  if (isSystemdAvailable()) {
    const service = path.basename(systemdServicePath(config.agentId));
    runCommand(`systemctl --user stop ${service}`);
    return { stopped: true, type: "systemd", service };
  }
  if (isLaunchdAvailable()) {
    const label = launchdLabel(config.agentId);
    runCommand(`launchctl stop ${label}`);
    return { stopped: true, type: "launchd", label };
  }
  return stopPidDaemon();
}

function restartService(): Record<string, unknown> {
  const config = loadConfig();
  if (isSystemdAvailable()) {
    const service = path.basename(systemdServicePath(config.agentId));
    runCommand(`systemctl --user restart ${service}`);
    return { restarted: true, type: "systemd", service };
  }
  if (isLaunchdAvailable()) {
    const label = launchdLabel(config.agentId);
    runCommand(`launchctl stop ${label}`);
    runCommand(`launchctl start ${label}`);
    return { restarted: true, type: "launchd", label };
  }
  stopPidDaemon();
  return startPidDaemon();
}

function uninstallService(): Record<string, unknown> {
  const config = loadConfig();

  // First stop the service
  try {
    stopService();
  } catch {
    // Best-effort stop
  }

  if (isSystemdAvailable()) {
    const servicePath = systemdServicePath(config.agentId);
    const service = path.basename(servicePath);
    try {
      runCommand(`systemctl --user disable ${service}`);
    } catch {
      // May not exist
    }
    if (fs.existsSync(servicePath)) {
      fs.unlinkSync(servicePath);
      runCommand("systemctl --user daemon-reload");
      return { uninstalled: true, type: "systemd", servicePath };
    }
    return { uninstalled: false, type: "systemd", error: "service_not_installed" };
  }

  if (isLaunchdAvailable()) {
    const plistPath = launchdServicePath(config.agentId);
    const label = launchdLabel(config.agentId);
    try {
      runCommand(`launchctl unload "${plistPath}"`);
    } catch {
      // May not be loaded
    }
    if (fs.existsSync(plistPath)) {
      fs.unlinkSync(plistPath);
      return { uninstalled: true, type: "launchd", plistPath, label };
    }
    return { uninstalled: false, type: "launchd", error: "service_not_installed" };
  }

  // Clean up PID file for non-service installs
  const pidFile = resolvePidFile(config.agentId);
  if (fs.existsSync(pidFile)) {
    fs.unlinkSync(pidFile);
  }
  return { uninstalled: true, type: "pid" };
}

async function logsService(options: Record<string, string>): Promise<void> {
  const config = loadConfig();
  const lines = options.lines ?? "50";
  const follow = options.follow === "true";

  if (isSystemdAvailable()) {
    const service = path.basename(systemdServicePath(config.agentId));
    const args = [
      "--user",
      "-u", service,
      "-n", lines,
      "--no-pager"
    ];
    if (follow) args.push("-f");

    const child = spawn("journalctl", args, { stdio: "inherit" });
    await new Promise<void>((resolve) => {
      child.on("close", () => resolve());
      child.on("error", (err) => {
        console.error(`[node-agent] journalctl failed: ${err.message}`);
        resolve();
      });
    });
    return;
  }

  // For launchd or pid-based daemons, check for log files
  const dataDir = expandHome(config.dataDir);
  const logPath = path.join(dataDir, "agents", config.agentId, "gateway.log");

  if (fs.existsSync(logPath)) {
    const tailArgs = ["-n", lines];
    if (follow) tailArgs.push("-f");
    tailArgs.push(logPath);

    const child = spawn("tail", tailArgs, { stdio: "inherit" });
    await new Promise<void>((resolve) => {
      child.on("close", () => resolve());
      child.on("error", (err) => {
        console.error(`[node-agent] tail failed: ${err.message}`);
        resolve();
      });
    });
    return;
  }

  console.log(`[node-agent] No logs found. Log path: ${logPath}`);
  if (isLaunchdAvailable()) {
    console.log(`[node-agent] For launchd services, check: ~/Library/Logs/DiagnosticReports/`);
  }
}

async function healthCheck(options: Record<string, string>): Promise<Record<string, unknown>> {
  const config = loadConfig();
  const url = options.url ?? `http://${config.gateway.host}:${config.gateway.port}`;
  const token = options.token ?? config.gateway.auth.token;
  const headers: Record<string, string> = {};
  if (config.gateway.auth.mode === "token" && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const startTime = Date.now();

  try {
    const res = await fetch(`${url}/health`, { headers });
    const latencyMs = Date.now() - startTime;

    if (res.ok) {
      const body = await res.json().catch(() => ({}));
      return {
        ok: true,
        status: res.status,
        latencyMs,
        body,
        url: `${url}/health`
      };
    }

    const body = await res.text().catch(() => "");
    return {
      ok: false,
      status: res.status,
      latencyMs,
      body,
      url: `${url}/health`
    };
  } catch (err) {
    const latencyMs = Date.now() - startTime;
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      latencyMs,
      url: `${url}/health`,
      hint: "Gateway may not be running. Try: node-agent gateway start"
    };
  }
}

function startPidDaemon(): Record<string, unknown> {
  const config = loadConfig();
  const pidFile = resolvePidFile(config.agentId);
  if (fs.existsSync(pidFile)) {
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    if (pid && isPidRunning(pid)) {
      return { started: false, type: "pid", pid, error: "already_running" };
    }
  }

  const entry = resolveEntryPoint();
  const env = {
    ...process.env,
    NODE_AGENT_CONFIG: resolveConfigPath()
  };
  const args = entry.endsWith(".ts")
    ? ["--loader", "ts-node/esm", entry]
    : [entry];
  const child = spawn(process.execPath, args, {
    env,
    detached: true,
    stdio: "ignore"
  });
  child.unref();
  ensureDir(path.dirname(pidFile));
  fs.writeFileSync(pidFile, String(child.pid), "utf8");
  return { started: true, type: "pid", pid: child.pid, entry };
}

function stopPidDaemon(): Record<string, unknown> {
  const config = loadConfig();
  const pidFile = resolvePidFile(config.agentId);
  if (!fs.existsSync(pidFile)) {
    return { stopped: false, type: "pid", error: "pid_missing" };
  }
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  if (!pid) {
    fs.unlinkSync(pidFile);
    return { stopped: false, type: "pid", error: "pid_invalid" };
  }
  try {
    process.kill(pid);
    fs.unlinkSync(pidFile);
    return { stopped: true, type: "pid", pid };
  } catch (err) {
    return { stopped: false, type: "pid", pid, error: err instanceof Error ? err.message : String(err) };
  }
}

function resolvePidFile(agentId: string): string {
  const dataDir = expandHome(loadConfig().dataDir);
  return path.join(dataDir, "agents", agentId, "gateway.pid");
}

function isPidRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function resolveProjectRoot(): string {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  return path.resolve(__dirname, "..");
}

function resolveEntryPoint(): string {
  const root = resolveProjectRoot();
  const distEntry = path.join(root, "dist", "index.js");
  if (fs.existsSync(distEntry)) return distEntry;
  return path.join(root, "src", "index.ts");
}

function resolveConfigPath(): string {
  const envPath = process.env.NODE_AGENT_CONFIG;
  if (envPath) return expandHome(envPath);
  return path.join(expandHome("~/.node-agent"), "config.json5");
}

function systemdServicePath(agentId: string): string {
  return path.join(os.homedir(), ".config", "systemd", "user", `node-agent-${agentId}.service`);
}

function launchdServicePath(agentId: string): string {
  return path.join(os.homedir(), "Library", "LaunchAgents", `${launchdLabel(agentId)}.plist`);
}

function launchdLabel(agentId: string): string {
  return `com.node-agent.${agentId}`;
}

function buildSystemdService(agentId: string, root: string, configPath: string): string {
  return `[Unit]
Description=Node Agent (${agentId})
After=network.target

[Service]
Type=simple
WorkingDirectory=${root}
ExecStart=${process.execPath} ${path.join(root, "dist", "index.js")}
Environment=NODE_AGENT_CONFIG=${configPath}
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`;
}

function buildLaunchdPlist(agentId: string, root: string, configPath: string): string {
  const label = launchdLabel(agentId);
  const execPath = process.execPath;
  const entry = path.join(root, "dist", "index.js");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${execPath}</string>
    <string>${entry}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${root}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_AGENT_CONFIG</key>
    <string>${configPath}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>
`;
}

function isSystemdAvailable(): boolean {
  if (process.platform !== "linux") return false;
  try {
    execSync("systemctl --user status", { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function isLaunchdAvailable(): boolean {
  return process.platform === "darwin";
}

function runCommand(cmd: string): void {
  try {
    execSync(cmd, { stdio: "ignore" });
  } catch (err) {
    console.error(`[node-agent] command failed: ${cmd}`);
    throw err;
  }
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}
