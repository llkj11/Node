/**
 * Tailscale integration for remote gateway access
 * Supports serve (tailnet-only) and funnel (public) modes
 * Adapted from MoltBot's tailscale.ts
 */
import { existsSync } from "node:fs";
import { spawn, execSync } from "node:child_process";

export type TailscaleMode = "off" | "serve" | "funnel";

export type TailscaleStatus = {
    available: boolean;
    binary: string | null;
    hostname: string | null;
    ips: string[];
};

/**
 * Run a command and capture output
 */
async function runExec(
    cmd: string,
    args: string[],
    opts: { timeoutMs?: number } = {}
): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
        const stdout: string[] = [];
        const stderr: string[] = [];

        child.stdout?.setEncoding("utf8");
        child.stderr?.setEncoding("utf8");
        child.stdout?.on("data", (d: string) => stdout.push(d));
        child.stderr?.on("data", (d: string) => stderr.push(d));

        const timeout = opts.timeoutMs
            ? setTimeout(() => {
                child.kill("SIGKILL");
                reject(new Error("timeout"));
            }, opts.timeoutMs)
            : null;

        child.on("error", (err) => {
            if (timeout) clearTimeout(timeout);
            reject(err);
        });

        child.on("close", (code) => {
            if (timeout) clearTimeout(timeout);
            if (code === 0) {
                resolve({ stdout: stdout.join(""), stderr: stderr.join("") });
            } else {
                const err = new Error(`Command failed: ${cmd} ${args.join(" ")}`);
                (err as any).stdout = stdout.join("");
                (err as any).stderr = stderr.join("");
                (err as any).code = code;
                reject(err);
            }
        });
    });
}

/**
 * Parse JSON that may have leading/trailing noise
 */
function parsePossiblyNoisyJson(stdout: string): Record<string, unknown> {
    const trimmed = stdout.trim();
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
        return JSON.parse(trimmed.slice(start, end + 1));
    }
    return JSON.parse(trimmed);
}

/**
 * Find the Tailscale binary using multiple strategies
 */
export async function findTailscaleBinary(): Promise<string | null> {
    const checkBinary = async (path: string): Promise<boolean> => {
        if (!path || !existsSync(path)) return false;
        try {
            await runExec(path, ["--version"], { timeoutMs: 3000 });
            return true;
        } catch {
            return false;
        }
    };

    // Strategy 1: which command
    try {
        const { stdout } = await runExec("which", ["tailscale"]);
        const fromPath = stdout.trim();
        if (fromPath && (await checkBinary(fromPath))) {
            return fromPath;
        }
    } catch {
        // continue
    }

    // Strategy 2: Known macOS app path
    const macAppPath = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";
    if (await checkBinary(macAppPath)) {
        return macAppPath;
    }

    // Strategy 3: Common Linux paths
    const linuxPaths = ["/usr/bin/tailscale", "/usr/local/bin/tailscale"];
    for (const p of linuxPaths) {
        if (await checkBinary(p)) {
            return p;
        }
    }

    return null;
}

let cachedBinary: string | null = null;

/**
 * Get cached Tailscale binary path
 */
export async function getTailscaleBinary(): Promise<string> {
    if (cachedBinary) return cachedBinary;
    cachedBinary = await findTailscaleBinary();
    return cachedBinary ?? "tailscale";
}

/**
 * Get Tailscale status information
 */
export async function getTailscaleStatus(): Promise<TailscaleStatus> {
    const binary = await findTailscaleBinary();
    if (!binary) {
        return { available: false, binary: null, hostname: null, ips: [] };
    }

    try {
        const { stdout } = await runExec(binary, ["status", "--json"], { timeoutMs: 5000 });
        const parsed = parsePossiblyNoisyJson(stdout);
        const self = parsed.Self as Record<string, unknown> | undefined;
        const dns = typeof self?.DNSName === "string" ? self.DNSName.replace(/\.$/, "") : null;
        const ips = Array.isArray(self?.TailscaleIPs) ? (self.TailscaleIPs as string[]) : [];

        return {
            available: true,
            binary,
            hostname: dns || (ips.length > 0 ? ips[0] : null),
            ips,
        };
    } catch {
        return { available: true, binary, hostname: null, ips: [] };
    }
}

/**
 * Get hostname accessible via Tailscale
 */
export async function getTailnetHostname(): Promise<string> {
    const status = await getTailscaleStatus();
    if (!status.hostname) {
        throw new Error("Could not determine Tailscale hostname");
    }
    return status.hostname;
}

/**
 * Run command with sudo fallback for permission errors
 */
async function execWithSudoFallback(
    bin: string,
    args: string[],
    opts: { timeoutMs?: number } = {}
): Promise<{ stdout: string; stderr: string }> {
    try {
        return await runExec(bin, args, opts);
    } catch (err: any) {
        const combined = `${err.stdout || ""}\n${err.stderr || ""}\n${err.message || ""}`.toLowerCase();
        const isPermDenied =
            combined.includes("permission denied") ||
            combined.includes("requires root") ||
            combined.includes("operation not permitted");

        if (!isPermDenied) throw err;

        // Retry with non-interactive sudo
        try {
            return await runExec("sudo", ["-n", bin, ...args], opts);
        } catch {
            throw err; // Surface original error
        }
    }
}

/**
 * Enable Tailscale serve mode (tailnet-only access)
 */
export async function enableTailscaleServe(port: number): Promise<void> {
    const bin = await getTailscaleBinary();
    await execWithSudoFallback(bin, ["serve", "--bg", "--yes", String(port)], {
        timeoutMs: 15000,
    });
}

/**
 * Disable Tailscale serve
 */
export async function disableTailscaleServe(): Promise<void> {
    const bin = await getTailscaleBinary();
    await execWithSudoFallback(bin, ["serve", "reset"], { timeoutMs: 15000 });
}

/**
 * Enable Tailscale funnel mode (public internet access)
 */
export async function enableTailscaleFunnel(port: number): Promise<void> {
    const bin = await getTailscaleBinary();
    await execWithSudoFallback(bin, ["funnel", "--bg", "--yes", String(port)], {
        timeoutMs: 15000,
    });
}

/**
 * Disable Tailscale funnel
 */
export async function disableTailscaleFunnel(): Promise<void> {
    const bin = await getTailscaleBinary();
    await execWithSudoFallback(bin, ["funnel", "reset"], { timeoutMs: 15000 });
}

/**
 * Set up Tailscale access based on mode
 */
export async function setupTailscaleAccess(
    port: number,
    mode: TailscaleMode
): Promise<{ hostname: string | null; mode: TailscaleMode }> {
    if (mode === "off") {
        return { hostname: null, mode };
    }

    const status = await getTailscaleStatus();
    if (!status.available) {
        console.warn("[node-agent] Tailscale not available, skipping remote access setup");
        return { hostname: null, mode: "off" };
    }

    if (mode === "serve") {
        await enableTailscaleServe(port);
    } else if (mode === "funnel") {
        await enableTailscaleFunnel(port);
    }

    return { hostname: status.hostname, mode };
}

/**
 * Tear down Tailscale access
 */
export async function teardownTailscaleAccess(mode: TailscaleMode): Promise<void> {
    if (mode === "serve") {
        await disableTailscaleServe();
    } else if (mode === "funnel") {
        await disableTailscaleFunnel();
    }
}
