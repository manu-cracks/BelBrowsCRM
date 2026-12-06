import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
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
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);
    const { id: appointmentId } = await context.params;
    const body = (await request.json()) as any;
    const action = body.action as string;

    if (action === "pay") {
      const updated = await op_registrar_pago_cita(env, user, {
        appointmentId,
        amountCents: Number(body.amountCents || 0),
        method: body.method,
        cashCents: body.cashCents,
        yapeCents: body.yapeCents,
        cardCents: body.cardCents,
        notes: body.notes,
      });
      return NextResponse.json({ success: true, appointment: updated });
    }

    if (action === "release_service") {
      const lima = getLimaNow();
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE appointment_services
           SET status = 'completada', released_at = COALESCE(released_at, ?)
           WHERE id = ? AND appointment_id = ?`
        ).bind(lima.isoLima, body.serviceItemId, appointmentId),
        env.DB.prepare(
          `UPDATE appointments
           SET status = CASE
             WHEN NOT EXISTS (
               SELECT 1 FROM appointment_services
               WHERE appointment_id = ? AND status != 'completada'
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
      const reason = String(body.reason || "").trim();
      if (!reason) {
        return NextResponse.json(
          { error: "El motivo de solicitud de eliminación es obligatorio." },
          { status: 400 }
        );
      }
      await env.DB.prepare(
        `UPDATE appointment_services
         SET deletion_requested = 1, deletion_reason = ?, deletion_requested_by = ?
         WHERE id = ? AND appointment_id = ?`
      )
        .bind(reason, user.id, body.serviceItemId, appointmentId)
        .run();
      return NextResponse.json({ success: true });
    }

    if (action === "reject_service_deletion") {
      if (user.role !== "admin") {
        return NextResponse.json({ error: "Solo admin puede rechazar solicitudes." }, { status: 403 });
      }
      await env.DB.prepare(
        `UPDATE appointment_services
         SET deletion_requested = 0, deletion_reason = NULL, deletion_requested_by = NULL
         WHERE id = ? AND appointment_id = ?`
      )
        .bind(body.serviceItemId, appointmentId)
        .run();
      return NextResponse.json({ success: true });
    }

    if (action === "approve_extorno") {
      const result = await op_aprobar_extorno_servicio(env, user, {
        serviceItemId: body.serviceItemId,
      });
      return NextResponse.json({ success: true, result });
    }

    if (action === "cancel_appointment") {
      if (user.role !== "admin") {
        return NextResponse.json(
          { error: "Solo la Administradora puede cancelar definitivamente una cita." },
          { status: 403 }
        );
      }
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE appointments SET status = 'cancelada', updated_at = datetime('now') WHERE id = ?"
        ).bind(appointmentId),
        env.DB.prepare(
          "UPDATE appointment_payments SET status = 'anulado', void_reason = ?, voided_by = ?, voided_at = ? WHERE appointment_id = ? AND status = 'activo'"
        ).bind(
          String(body.reason || "Cita cancelada por administración"),
          user.id,
          getLimaNow().isoLima,
          appointmentId
        ),
      ]);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Acción no soportada." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error procesando acción en cita" },
      { status: 400 }
    );
  }
}
