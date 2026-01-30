export type GatewayMessage =
    | { type: "hello"; agentId?: string; version?: string }
    | { type: "error"; message: string }
    | { type: "chat.stream"; text: string; runId?: string }
    | { type: "chat.complete"; runId?: string }
    | { type: "pong" };

export type GatewayBrowserClient = {
    connected: boolean;
    send: (message: unknown) => void;
    request: <T = unknown>(method: string, params?: unknown) => Promise<T>;
    close: () => void;
    onMessage: (handler: (msg: GatewayMessage) => void) => void;
    onClose: (handler: () => void) => void;
    onOpen: (handler: () => void) => void;
};

export type GatewayHelloOk = {
    agentId?: string;
    version?: string;
};

export function createGatewayClient(url: string): GatewayBrowserClient {
    let ws: WebSocket | null = null;
    let connected = false;
    let messageHandlers: ((msg: GatewayMessage) => void)[] = [];
    let closeHandlers: (() => void)[] = [];
    let openHandlers: (() => void)[] = [];
    let requestId = 0;
    const pendingRequests = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

    const connect = () => {
        ws = new WebSocket(url);

        ws.onopen = () => {
            connected = true;
            openHandlers.forEach(h => h());
        };

        ws.onclose = () => {
            connected = false;
            closeHandlers.forEach(h => h());
            pendingRequests.forEach(({ reject }) => reject(new Error("Connection closed")));
            pendingRequests.clear();
        };

        ws.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);

                // Handle RPC responses
                if (msg.id !== undefined && pendingRequests.has(msg.id)) {
                    const pending = pendingRequests.get(msg.id)!;
                    pendingRequests.delete(msg.id);
                    if (msg.error) {
                        pending.reject(new Error(msg.error.message || "RPC error"));
                    } else {
                        pending.resolve(msg.result);
                    }
                    return;
                }

                messageHandlers.forEach(h => h(msg));
            } catch {
                // Ignore parse errors
            }
        };
    };

    connect();

    return {
        get connected() { return connected; },

        send(message: unknown) {
            if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify(message));
            }
        },

        async request<T = unknown>(method: string, params?: unknown): Promise<T> {
            if (!ws || ws.readyState !== WebSocket.OPEN) {
                throw new Error("Not connected");
            }
            const id = ++requestId;
            return new Promise((resolve, reject) => {
                pendingRequests.set(id, { resolve: resolve as (v: unknown) => void, reject });
                ws!.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));

                // Timeout after 30s
                setTimeout(() => {
                    if (pendingRequests.has(id)) {
                        pendingRequests.delete(id);
                        reject(new Error("Request timeout"));
                    }
                }, 30000);
            });
        },

        close() {
            if (ws) {
                ws.close();
                ws = null;
            }
        },

        onMessage(handler: (msg: GatewayMessage) => void) {
            messageHandlers.push(handler);
        },

        onClose(handler: () => void) {
            closeHandlers.push(handler);
        },

        onOpen(handler: () => void) {
            openHandlers.push(handler);
        }
    };
}

// HTTP helpers for REST endpoints
export async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
    const res = await fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...options?.headers,
        },
    });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }
    return res.json();
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
    return fetchJson<T>(url, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

export async function putJson<T>(url: string, body: unknown): Promise<T> {
    return fetchJson<T>(url, {
        method: "PUT",
        body: JSON.stringify(body),
    });
}
