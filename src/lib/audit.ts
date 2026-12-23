import { getRequestId, logStructured } from "./http-error";

export interface AuditEntry {
  userId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  details?: Record<string, unknown>;
  request?: Request;
}

export async function recordAuditLog(db: D1Database | undefined, entry: AuditEntry): Promise<void> {
  const requestId = getRequestId(entry.request);
  const ip =
    entry.request?.headers.get("cf-connecting-ip") ||
    entry.request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    null;

  logStructured("info", "audit", {
    requestId,
    userId: entry.userId ?? null,
    action: entry.action,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId ?? null,
    ip,
  });

  if (!db) return;
  try {
    await db
      .prepare(
        `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, ip_address, request_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`
      )
      .bind(
        `aud-${crypto.randomUUID()}`,
        entry.userId ?? null,
        entry.action,
        entry.entityType ?? null,
        entry.entityId ?? null,
        entry.details ? JSON.stringify(entry.details).slice(0, 4000) : null,
        ip,
        requestId
      )
      .run();
  } catch {
    // No bloquear la operación principal si la tabla aún no fue migrada
  }
}
