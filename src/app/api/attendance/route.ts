import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { AppError, handleApiError } from "@/lib/http-error";
import { op_marcar_asistencia_qr } from "@/lib/db/operations";
import { resolvePeriodRange } from "@/lib/lima-time";
import type { PeriodType } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    const url = new URL(request.url);
    const period = (url.searchParams.get("period") as PeriodType) || "diario";
    const date = url.searchParams.get("date") || undefined;
    const endDate = url.searchParams.get("endDate") || undefined;
    const range = resolvePeriodRange(period, date, endDate);

    const [attRes, breaksRes] = await env.DB.batch([
      env.DB.prepare(
        `SELECT a.*, s.full_name AS specialist_name, s.specialty, s.qr_code
         FROM attendances a
         JOIN specialists s ON s.id = a.specialist_id
         WHERE a.work_date BETWEEN ? AND ?
         ORDER BY a.work_date DESC, a.check_in ASC
         LIMIT 500`
      ).bind(range.startDate, range.endDate),
      env.DB.prepare(
        `SELECT b.*
         FROM attendance_breaks b
         JOIN attendances a ON a.id = b.attendance_id
         WHERE a.work_date BETWEEN ? AND ?
         ORDER BY b.created_at ASC
         LIMIT 2000`
      ).bind(range.startDate, range.endDate),
    ]);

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

    return NextResponse.json({ range, attendances });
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
