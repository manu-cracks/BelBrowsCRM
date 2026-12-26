import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { getAppEnv } from "@/lib/cloudflare";
import { AppError, handleApiError } from "@/lib/http-error";
import { op_ajustar_asistencia_manual, op_marcar_asistencia_qr } from "@/lib/db/operations";
import { resolvePeriodRange } from "@/lib/lima-time";
import { isAdminRole, type PeriodType } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    const url = new URL(request.url);
    const requestedPeriod = (url.searchParams.get("period") as PeriodType) || "diario";
    // Recepcionista solo consulta el día operativo (nómina quincenal/mensual/anual es solo Admin/Superadmin)
    const period: PeriodType = isAdminRole(user.role) ? requestedPeriod : "diario";
    const date = url.searchParams.get("date") || undefined;
    const endDate = isAdminRole(user.role) ? url.searchParams.get("endDate") || undefined : undefined;
    const range = resolvePeriodRange(period, date, endDate);

    const batchQueries: D1PreparedStatement[] = [
      env.DB.prepare(
        `SELECT a.*, s.full_name AS specialist_name, s.specialty, s.qr_code, s.is_active AS specialist_active
         FROM attendances a
         JOIN specialists s ON s.id = a.specialist_id
         WHERE a.work_date BETWEEN ? AND ?
         ORDER BY a.work_date DESC, a.check_in ASC
         LIMIT 2500`
      ).bind(range.startDate, range.endDate),
      env.DB.prepare(
        `SELECT b.*
         FROM attendance_breaks b
         JOIN attendances a ON a.id = b.attendance_id
         WHERE a.work_date BETWEEN ? AND ?
         ORDER BY b.created_at ASC
         LIMIT 6000`
      ).bind(range.startDate, range.endDate),
      env.DB.prepare(
        `SELECT aps.specialist_id,
                COUNT(*) AS services_count,
                COALESCE(SUM(aps.commission_cents), 0) AS total_commission_cents,
                COALESCE(SUM(aps.service_price_cents), 0) AS total_revenue_cents
         FROM appointment_services aps
         JOIN appointments ap ON ap.id = aps.appointment_id
         WHERE ap.appointment_date BETWEEN ? AND ?
           AND ap.status != 'cancelada'
           AND ap.payment_status = 'total'
         GROUP BY aps.specialist_id`
      ).bind(range.startDate, range.endDate),
      env.DB.prepare(
        `SELECT id, full_name, specialty, rotation_order, qr_code, phone, is_active
         FROM specialists
         ORDER BY is_active DESC, rotation_order ASC, full_name ASC`
      ),
    ];

    const results = await env.DB.batch(batchQueries);
    const attRes = results[0];
    const breaksRes = results[1];
    const commRes = results[2];
    const allSpecRes = results[3];

    let adjRows: Record<string, unknown>[] = [];
    if (isAdminRole(user.role)) {
      try {
        const adjRes = await env.DB.prepare(
          `SELECT al.id, al.entity_id, al.details_json, al.created_at,
                  COALESCE(u.full_name, u.username, 'Admin') AS actor_name
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.user_id
           WHERE al.action = 'attendance.manual_adjust'
           ORDER BY al.created_at DESC
           LIMIT 100`
        ).all<Record<string, unknown>>();
        adjRows = adjRes.results ?? [];
      } catch {
        // Si audit_logs aún no está migrado en este entorno, no bloquear asistencia
        adjRows = [];
      }
    }

    const breaksByAtt = new Map<string, Record<string, unknown>[]>();
    for (const br of (breaksRes.results ?? []) as Record<string, unknown>[]) {
      const attId = String(br.attendance_id);
      const arr = breaksByAtt.get(attId) ?? [];
      arr.push(br);
      breaksByAtt.set(attId, arr);
    }

    const attendances = ((attRes.results ?? []) as Record<string, unknown>[]).map((a) => ({
      ...a,
      breaks: breaksByAtt.get(String(a.id)) ?? [],
    }));

    const commissionsBySpecialist: Record<
      string,
      { servicesCount: number; commissionCents: number; revenueCents: number }
    > = {};
    if (isAdminRole(user.role)) {
      for (const row of (commRes.results ?? []) as Record<string, unknown>[]) {
        commissionsBySpecialist[String(row.specialist_id)] = {
          servicesCount: Number(row.services_count || 0),
          commissionCents: Number(row.total_commission_cents || 0),
          revenueCents: Number(row.total_revenue_cents || 0),
        };
      }
    }

    const adjustments = adjRows.map((r) => {
      let details: Record<string, unknown> = {};
      try {
        details = r.details_json ? JSON.parse(String(r.details_json)) : {};
      } catch {
        details = {};
      }
      return {
        id: String(r.id),
        entityId: String(r.entity_id || ""),
        actorName: String(r.actor_name || "Admin"),
        createdAt: String(r.created_at || ""),
        ...details,
      };
    });

    return NextResponse.json({
      range,
      userRole: user.role,
      attendances,
      allSpecialists: allSpecRes.results ?? [],
      commissionsBySpecialist,
      adjustments,
    });
  } catch (err) {
    return handleApiError(err, "attendance.get", request, "Error consultando asistencia.");
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppError("Cuerpo de solicitud inválido.", 400);
    }
    const result = await op_marcar_asistencia_qr(env, {
      qrOrSpecialistId: String(body.qrOrSpecialistId || "").slice(0, 120),
      action: body.action,
      reason: body.reason,
      notes: body.notes ? String(body.notes).slice(0, 300) : undefined,
    });
    return NextResponse.json({ success: true, result });
  } catch (err) {
    return handleApiError(err, "attendance.post", request, "Error procesando marcación QR.");
  }
}

export async function PATCH(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin"], env.SESSION_SECRET, env.DB);
    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppError("Cuerpo de solicitud inválido.", 400);
    }

    const result = await op_ajustar_asistencia_manual(env, {
      attendanceId: body.attendanceId ? String(body.attendanceId) : undefined,
      specialistId: String(body.specialistId || ""),
      workDate: String(body.workDate || ""),
      checkIn: String(body.checkIn || ""),
      checkOut: body.checkOut ? String(body.checkOut) : null,
      absenceMinutes: body.absenceMinutes !== undefined ? Number(body.absenceMinutes) : undefined,
      statusOverride: body.statusOverride,
      notes: String(body.notes || ""),
    });

    await recordAuditLog(env.DB, {
      userId: user.id,
      action: "attendance.manual_adjust",
      entityType: "attendances",
      entityId: result.id,
      details: {
        specialistId: result.specialistId,
        specialistName: result.specialistName,
        workDate: result.workDate,
        before: result.before,
        after: result.after,
        notes: result.notes,
      },
      request,
    });

    return NextResponse.json({ success: true, result });
  } catch (err) {
    return handleApiError(err, "attendance.patch", request, "Error aplicando ajuste manual de asistencia.");
  }
}
