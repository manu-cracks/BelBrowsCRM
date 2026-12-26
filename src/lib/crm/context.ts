import { NextResponse } from "next/server";
import { requireSession } from "../auth";
import { getAppEnv } from "../cloudflare";

/** Inquilino único: todo el personal del salón comparte los datos del CRM. */
export const CRM_ACCOUNT_ID = "belbros";

export type CrmRole = "superadmin" | "owner" | "agent";

export interface CrmContext {
  db: D1Database;
  media?: R2Bucket;
  accountId: string;
  userId: string;
  role: CrmRole;
}

export class CrmError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/**
 * Sustituye a auth.uid() + RLS. El rol y el estado se leen de D1 (no de la cookie)
 * para que una cuenta desactivada pierda el acceso de inmediato.
 */
export async function requireCrmContext(minRole: CrmRole): Promise<CrmContext> {
  const env = await getAppEnv();
  let userId: string;
  try {
    userId = (await requireSession(undefined, env.SESSION_SECRET)).id;
  } catch {
    throw new CrmError("No autenticado. Inicia sesión para continuar.", 401);
  }
  const user = await env.DB.prepare("SELECT role, is_active FROM users WHERE id = ?")
    .bind(userId)
    .first<{ role: string; is_active: number }>();
  if (!user || user.is_active !== 1) throw new CrmError("Cuenta inactiva.", 401);
  const role: CrmRole =
    user.role === "superadmin" ? "superadmin" : user.role === "admin" ? "owner" : "agent";
  if (minRole === "superadmin" && role !== "superadmin") {
    throw new CrmError("Solo el Superadmin tiene acceso a esta sección técnica del CRM.", 403);
  }
  if (minRole === "owner" && role !== "owner" && role !== "superadmin") {
    throw new CrmError("No tienes permisos para esta acción.", 403);
  }
  return { db: env.DB, media: env.MEDIA, accountId: CRM_ACCOUNT_ID, userId, role };
}

export async function withCrm(
  minRole: CrmRole,
  handler: (ctx: CrmContext) => Promise<unknown>
): Promise<NextResponse> {
  try {
    return NextResponse.json(await handler(await requireCrmContext(minRole)));
  } catch (err) {
    if (err instanceof CrmError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[crm]", err);
    return NextResponse.json({ error: "Error interno del CRM." }, { status: 500 });
  }
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new CrmError("Solicitud inválida.");
  }
  return body as Record<string, unknown>;
}
