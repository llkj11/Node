export type AuditEvent = {
  timestamp: string;
  action: string;
  details?: Record<string, unknown>;
};

export function recordAudit(_event: AuditEvent): void {
  return;
}
