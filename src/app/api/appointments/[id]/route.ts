import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { isAdminRole } from "@/lib/types";
import { recordAuditLog } from "@/lib/audit";
import { AppError, handleApiError } from "@/lib/http-error";
import { withIdempotency } from "@/lib/idempotency";
import { invalidateDashboardCache } from "@/lib/kv-cache";
import {
  op_aprobar_extorno_servicio,
  op_registrar_pago_cita,
} from "@/lib/db/operations";
import { getLimaNow } from "@/lib/lima-time";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
    const { id: appointmentId } = await context.params;
    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppError("Cuerpo de solicitud inválido.", 400);
    }
    const action = String(body.action || "");

    if (action === "pay") {
      return await withIdempotency(env.DB, `appt_pay:${appointmentId}:${user.id}`, request, async () => {
        const updated = await op_registrar_pago_cita(env, user, {
          appointmentId,
          amountCents: Number(body.amountCents || 0),
          method: body.method,
          cashCents: body.cashCents,
          yapeCents: body.yapeCents,
          cardCents: body.cardCents,
          notes: body.notes ? String(body.notes).slice(0, 300) : undefined,
        });
        await recordAuditLog(env.DB, {
          userId: user.id,
          action: "appointments.pay",
          entityType: "appointments",
          entityId: appointmentId,
          details: { amountCents: Number(body.amountCents || 0), method: body.method },
          request,
        });
        await invalidateDashboardCache(env.BELL_PRO_KV);
        return { body: { success: true, appointment: updated } };
      });
    }

    if (action === "release_service") {
      const lima = getLimaNow();
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE appointment_services
           SET status = 'completada', released_at = COALESCE(released_at, ?)
           WHERE id = ? AND appointment_id = ? AND deleted_at IS NULL`
        ).bind(lima.isoLima, String(body.serviceItemId || ""), appointmentId),
        env.DB.prepare(
          `UPDATE appointments
           SET status = CASE
             WHEN NOT EXISTS (
               SELECT 1 FROM appointment_services
               WHERE appointment_id = ? AND deleted_at IS NULL AND status != 'completada'
             ) THEN 'completada'
             ELSE 'en_atencion'
           END,
           updated_at = datetime('now')
           WHERE id = ?`
        ).bind(appointmentId, appointmentId),
      ]);
      return NextResponse.json({ success: true });
    }

    if (action === "request_service_deletion") {
      const reason = String(body.reason || "").trim().slice(0, 300);
      if (!reason) {
        throw new AppError("El motivo de solicitud de eliminación es obligatorio.", 400);
      }
      await env.DB.prepare(
        `UPDATE appointment_services
         SET deletion_requested = 1, deletion_reason = ?, deletion_requested_by = ?
         WHERE id = ? AND appointment_id = ? AND deleted_at IS NULL`
      )
        .bind(reason, user.id, String(body.serviceItemId || ""), appointmentId)
        .run();
      return NextResponse.json({ success: true });
    }

    if (action === "reject_service_deletion") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo admin puede rechazar solicitudes.", 403);
      }
      await env.DB.prepare(
        `UPDATE appointment_services
         SET deletion_requested = 0, deletion_reason = NULL, deletion_requested_by = NULL
         WHERE id = ? AND appointment_id = ?`
      )
        .bind(String(body.serviceItemId || ""), appointmentId)
        .run();
      return NextResponse.json({ success: true });
    }

    if (action === "approve_extorno") {
      const result = await op_aprobar_extorno_servicio(env, user, {
        appointmentId,
        serviceItemId: String(body.serviceItemId || ""),
      });
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "appointments.approve_extorno",
        entityType: "appointments",
        entityId: appointmentId,
        details: { serviceItemId: body.serviceItemId, ...result },
        request,
      });
      await invalidateDashboardCache(env.BELL_PRO_KV);
      return NextResponse.json({ success: true, result });
    }

    if (action === "cancel_appointment") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo la Administradora puede cancelar definitivamente una cita.", 403);
      }
      const reason = String(body.reason || "Cita cancelada por administración").trim().slice(0, 300);
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE appointments SET status = 'cancelada', updated_at = datetime('now') WHERE id = ?"
        ).bind(appointmentId),
        env.DB.prepare(
          "UPDATE appointment_payments SET status = 'anulado', void_reason = ?, voided_by = ?, voided_at = ? WHERE appointment_id = ? AND status = 'activo'"
        ).bind(reason, user.id, getLimaNow().isoLima, appointmentId),
      ]);
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "appointments.cancel",
        entityType: "appointments",
        entityId: appointmentId,
        details: { reason },
        request,
      });
      await invalidateDashboardCache(env.BELL_PRO_KV);
      return NextResponse.json({ success: true });
    }

    throw new AppError("Acción no soportada.", 400);
  } catch (err) {
    return handleApiError(err, "appointments.action", request, "Error procesando acción en cita.");
  }
}
