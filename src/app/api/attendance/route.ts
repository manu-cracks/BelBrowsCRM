import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { op_marcar_asistencia_qr } from "@/lib/db/operations";
import { resolvePeriodRange } from "@/lib/lima-time";
import type { PeriodType } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);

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
         ORDER BY a.work_date DESC, a.check_in ASC`
      ).bind(range.startDate, range.endDate),
      env.DB.prepare(
        `SELECT b.*
         FROM attendance_breaks b
         JOIN attendances a ON a.id = b.attendance_id
         WHERE a.work_date BETWEEN ? AND ?
         ORDER BY b.created_at ASC`
      ).bind(range.startDate, range.endDate),
    ]);

    const breaksByAtt = new Map<string, any[]>();
    for (const br of (breaksRes.results ?? []) as any[]) {
      const arr = breaksByAtt.get(br.attendance_id) ?? [];
      arr.push(br);
      breaksByAtt.set(br.attendance_id, arr);
    }

    const attendances = ((attRes.results ?? []) as any[]).map((a) => ({
      ...a,
      breaks: breaksByAtt.get(a.id) ?? [],
    }));

    return NextResponse.json({ range, attendances });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error consultando asistencia" },
      { status: err?.message?.startsWith("NO_AUTORIZADO") ? 401 : 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);
    const body = (await request.json()) as any;
    const result = await op_marcar_asistencia_qr(env, {
      qrOrSpecialistId: String(body.qrOrSpecialistId || ""),
      action: body.action,
      reason: body.reason,
      notes: body.notes,
    });
    return NextResponse.json({ success: true, result });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error procesando marcación QR" },
      { status: 400 }
    );
  }
}
