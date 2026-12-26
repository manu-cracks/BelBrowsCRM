import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { recordAuditLog } from "@/lib/audit";
import { AppError, handleApiError } from "@/lib/http-error";
import { withIdempotency } from "@/lib/idempotency";
import { invalidateDashboardCache } from "@/lib/kv-cache";
import { saveDniBackup } from "@/lib/dni-lookup";
import { op_registrar_cita_completa } from "@/lib/db/operations";
import { getLimaNow, isValidIsoDate } from "@/lib/lima-time";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    const url = new URL(request.url);
    const rawDate = url.searchParams.get("date");
    const date = rawDate && isValidIsoDate(rawDate) ? rawDate : getLimaNow().dateStr;

    const [apptsRes, itemsRes, paymentsRes] = await env.DB.batch([
      env.DB.prepare(
        `SELECT * FROM appointments
         WHERE appointment_date = ?
         ORDER BY start_time ASC, created_at ASC
         LIMIT 500`
      ).bind(date),
      env.DB.prepare(
        `SELECT aps.*
         FROM appointment_services aps
         JOIN appointments a ON a.id = aps.appointment_id
         WHERE a.appointment_date = ? AND aps.deleted_at IS NULL
         ORDER BY aps.start_time ASC, aps.created_at ASC
         LIMIT 2000`
      ).bind(date),
      env.DB.prepare(
        `SELECT ap.*
         FROM appointment_payments ap
         JOIN appointments a ON a.id = ap.appointment_id
         WHERE a.appointment_date = ? AND ap.status = 'activo'
         ORDER BY ap.paid_at ASC
         LIMIT 2000`
      ).bind(date),
    ]);

    const itemsByAppt = new Map<string, Record<string, unknown>[]>();
    for (const item of (itemsRes.results ?? []) as Record<string, unknown>[]) {
      const apptId = String(item.appointment_id);
      const arr = itemsByAppt.get(apptId) ?? [];
      arr.push(item);
      itemsByAppt.set(apptId, arr);
    }

    const paymentsByAppt = new Map<string, Record<string, unknown>[]>();
    for (const pay of (paymentsRes.results ?? []) as Record<string, unknown>[]) {
      const apptId = String(pay.appointment_id);
      const arr = paymentsByAppt.get(apptId) ?? [];
      arr.push(pay);
      paymentsByAppt.set(apptId, arr);
    }

    const appointments = ((apptsRes.results ?? []) as Record<string, unknown>[]).map((a) => ({
      ...a,
      services: itemsByAppt.get(String(a.id)) ?? [],
      payments: paymentsByAppt.get(String(a.id)) ?? [],
    }));

    return NextResponse.json({ date, appointments });
  } catch (err) {
    return handleApiError(err, "appointments.get", request, "Error consultando citas.");
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
    const body = (await request.json().catch(() => null)) as
      | (Parameters<typeof op_registrar_cita_completa>[2] & {
          clientDni?: string;
          clientFirstName?: string;
          clientLastName?: string;
        })
      | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppError("Cuerpo de solicitud inválido.", 400);
    }
    return await withIdempotency(env.DB, `appt_create:${user.id}`, request, async () => {
      const created = await op_registrar_cita_completa(env, user, body);

      // Respaldo automático de DNI en KV para futuras citas (cubre menores/17-18 o registros manuales)
      if (body.clientDni && /^\d{8}$/.test(String(body.clientDni).replace(/\D/g, ""))) {
        const first = String(body.clientFirstName || "").trim();
        const last = String(body.clientLastName || "").trim();
        if (first && last) {
          await saveDniBackup(env.BELL_PRO_KV, {
            dni: body.clientDni,
            nombres: first,
            apellidos: last,
            phone: body.clientPhone,
            source: "salon",
          });
        }
      }

      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "appointments.create",
        entityType: "appointments",
        entityId: (created as { id?: string } | null)?.id,
        request,
      });
      await invalidateDashboardCache(env.BELL_PRO_KV);
      return { body: { success: true, appointment: created } };
    });
  } catch (err) {
    return handleApiError(err, "appointments.post", request, "Error registrando cita.");
  }
}
