import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { op_registrar_cita_completa } from "@/lib/db/operations";
import { getLimaNow } from "@/lib/lima-time";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);

    const url = new URL(request.url);
    const date = url.searchParams.get("date") || getLimaNow().dateStr;

    const [apptsRes, itemsRes, paymentsRes] = await env.DB.batch([
      env.DB.prepare(
        `SELECT * FROM appointments
         WHERE appointment_date = ?
         ORDER BY start_time ASC, created_at ASC`
      ).bind(date),
      env.DB.prepare(
        `SELECT aps.*
         FROM appointment_services aps
         JOIN appointments a ON a.id = aps.appointment_id
         WHERE a.appointment_date = ?
         ORDER BY aps.start_time ASC, aps.created_at ASC`
      ).bind(date),
      env.DB.prepare(
        `SELECT ap.*
         FROM appointment_payments ap
         JOIN appointments a ON a.id = ap.appointment_id
         WHERE a.appointment_date = ? AND ap.status = 'activo'
         ORDER BY ap.paid_at ASC`
      ).bind(date),
    ]);

    const itemsByAppt = new Map<string, any[]>();
    for (const item of (itemsRes.results ?? []) as any[]) {
      const arr = itemsByAppt.get(item.appointment_id) ?? [];
      arr.push(item);
      itemsByAppt.set(item.appointment_id, arr);
    }

    const paymentsByAppt = new Map<string, any[]>();
    for (const pay of (paymentsRes.results ?? []) as any[]) {
      const arr = paymentsByAppt.get(pay.appointment_id) ?? [];
      arr.push(pay);
      paymentsByAppt.set(pay.appointment_id, arr);
    }

    const appointments = ((apptsRes.results ?? []) as any[]).map((a) => ({
      ...a,
      services: itemsByAppt.get(a.id) ?? [],
      payments: paymentsByAppt.get(a.id) ?? [],
    }));

    return NextResponse.json({ date, appointments });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error consultando citas" },
      { status: err?.message?.startsWith("NO_AUTORIZADO") ? 401 : 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);
    const body = (await request.json()) as any;
    const created = await op_registrar_cita_completa(env, user, body);
    return NextResponse.json({ success: true, appointment: created });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error registrando cita" },
      { status: 400 }
    );
  }
}
