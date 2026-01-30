export type ProviderErrorReason = "auth" | "rate_limit" | "overloaded" | "timeout" | "unknown";

export class ProviderRequestError extends Error {
  readonly provider: string;
  readonly status?: number;
  readonly body?: string;
  readonly reason: ProviderErrorReason;

  constructor(params: {
    provider: string;
    status?: number;
    body?: string;
    reason: ProviderErrorReason;
    message?: string;
  }) {
    super(params.message ?? `${params.provider} request failed (${params.status ?? "unknown"})`);
    this.name = "ProviderRequestError";
    this.provider = params.provider;
    this.status = params.status;
    this.body = params.body;
    this.reason = params.reason;
  }
}

export function inferProviderErrorReason(status?: number, body?: string): ProviderErrorReason {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status === 408 || status === 504) return "timeout";
  if (status && status >= 500) return "overloaded";

  const message = (body ?? "").toLowerCase();
  if (message.includes("rate limit") || message.includes("too many requests")) return "rate_limit";
  if (message.includes("overloaded") || message.includes("capacity")) return "overloaded";
  if (message.includes("timeout")) return "timeout";
  if (
    message.includes("unauthorized") ||
    message.includes("invalid api key") ||
    message.includes("invalid_grant") ||
    message.includes("invalid token") ||
    message.includes("expired token")
  ) {
    return "auth";
  }

  return "unknown";
}

export function classifyProviderError(err: unknown): ProviderErrorReason {
  if (err instanceof ProviderRequestError) return err.reason;
  if (err instanceof Error) {
    const message = err.message.toLowerCase();
    if (message.includes("401") || message.includes("403") || message.includes("unauthorized")) {
      return "auth";
    }
    if (message.includes("429") || message.includes("rate limit") || message.includes("too many requests")) {
      return "rate_limit";
    }
    if (message.includes("timeout") || message.includes("504")) return "timeout";
    if (message.includes("overloaded") || message.includes("temporarily unavailable") || message.includes("503")) {
      return "overloaded";
    }
  }
  return "unknown";
}

export function shouldRotateAuthProfile(reason: ProviderErrorReason): boolean {
  return reason === "auth" || reason === "rate_limit" || reason === "overloaded";
}

export function isRetryableProviderError(err: unknown): boolean {
  const reason = classifyProviderError(err);
  return reason === "rate_limit" || reason === "overloaded" || reason === "timeout";
}
