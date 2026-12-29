import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { handleApiError } from "@/lib/http-error";

export interface ClientSummaryRow {
  phone: string;
  client_name: string;
  total_visits: number;
  completed_visits: number;
  cancelled_visits: number;
  total_spent_cents: number;
  last_visit_date: string;
  first_visit_date: string;
}

export interface ClientHistoryItem {
  id: string;
  appointment_code: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  modality: string;
  status: string;
  payment_status: string;
  total_price_cents: number;
  advance_amount_cents: number;
  balance_cents: number;
  notes: string | null;
  services: Array<{
    id: string;
    service_name: string;
    specialist_name: string | null;
    service_price_cents: number;
    status: string;
  }>;
}

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    // Solo admin y superadmin pueden consultar el historial consolidado de clientes
    await requireSession(["admin"], env.SESSION_SECRET, env.DB);

    const url = new URL(request.url);
    const phoneParam = String(url.searchParams.get("phone") || "").trim();

    // Modo detalle: historial cronológico de una clienta específica por celular
    if (phoneParam) {
      const apptsRes = await env.DB.prepare(
        `SELECT id, appointment_code, client_name, client_phone, appointment_date,
                start_time, end_time, modality, status, payment_status,
                total_price_cents, advance_amount_cents, balance_cents, notes
         FROM appointments
         WHERE TRIM(client_phone) = ?
         ORDER BY appointment_date DESC, start_time DESC, created_at DESC
         LIMIT 50`
      )
        .bind(phoneParam)
        .all<{
          id: string;
          appointment_code: string;
          client_name: string;
          client_phone: string;
          appointment_date: string;
          start_time: string;
          end_time: string;
          modality: string;
          status: string;
          payment_status: string;
          total_price_cents: number;
          advance_amount_cents: number;
          balance_cents: number;
          notes: string | null;
        }>();

      const appts = apptsRes.results || [];
      if (appts.length === 0) {
        return NextResponse.json({
          client: null,
          history: [],
        });
      }

      const apptIds = appts.map((a) => a.id);
      const placeholders = apptIds.map(() => "?").join(", ");
      const srvRes = await env.DB.prepare(
        `SELECT id, appointment_id, service_name, specialist_name, service_price_cents, status
         FROM appointment_services
         WHERE appointment_id IN (${placeholders})
         ORDER BY start_time ASC`
      )
        .bind(...apptIds)
        .all<{
          id: string;
          appointment_id: string;
          service_name: string;
          specialist_name: string | null;
          service_price_cents: number;
          status: string;
        }>();

      const servicesByAppt = new Map<string, ClientHistoryItem["services"]>();
      for (const s of srvRes.results || []) {
        const list = servicesByAppt.get(s.appointment_id) || [];
        list.push({
          id: s.id,
          service_name: s.service_name,
          specialist_name: s.specialist_name,
          service_price_cents: Number(s.service_price_cents || 0),
          status: s.status,
        });
        servicesByAppt.set(s.appointment_id, list);
      }

      const history: ClientHistoryItem[] = appts.map((a) => ({
        id: a.id,
        appointment_code: a.appointment_code,
        appointment_date: a.appointment_date,
        start_time: a.start_time,
        end_time: a.end_time,
        modality: a.modality,
        status: a.status,
        payment_status: a.payment_status,
        total_price_cents: Number(a.total_price_cents || 0),
        advance_amount_cents: Number(a.advance_amount_cents || 0),
        balance_cents: Number(a.balance_cents || 0),
        notes: a.notes,
        services: servicesByAppt.get(a.id) || [],
      }));

      const nonCancelled = appts.filter((a) => a.status !== "cancelada");
      const completed = appts.filter((a) => a.status === "completada");
      const cancelled = appts.filter((a) => a.status === "cancelada");
      const totalSpentCents = nonCancelled.reduce(
        (acc, a) => acc + Number(a.total_price_cents || 0),
        0
      );

      return NextResponse.json({
        client: {
          phone: phoneParam,
          client_name: appts[0].client_name,
          total_visits: nonCancelled.length,
          completed_visits: completed.length,
          cancelled_visits: cancelled.length,
          total_spent_cents: totalSpentCents,
          last_visit_date: appts[0].appointment_date,
          first_visit_date: appts[appts.length - 1].appointment_date,
        },
        history,
      });
    }

    // Modo listado: resumen agrupado por número de celular
    const search = String(url.searchParams.get("search") || "")
      .trim()
      .toLowerCase()
      .slice(0, 80);

    const whereClause = search
      ? "WHERE LOWER(client_name) LIKE ? OR LOWER(client_phone) LIKE ?"
      : "";
    const binds = search ? [`%${search}%`, `%${search}%`] : [];

    const [listRes, summaryRow] = await Promise.all([
      env.DB.prepare(
        `SELECT
           TRIM(client_phone) AS phone,
           (
             SELECT a2.client_name
             FROM appointments a2
             WHERE TRIM(a2.client_phone) = TRIM(a.client_phone)
             ORDER BY a2.appointment_date DESC, a2.created_at DESC
             LIMIT 1
           ) AS client_name,
           SUM(CASE WHEN status != 'cancelada' THEN 1 ELSE 0 END) AS total_visits,
           SUM(CASE WHEN status = 'completada' THEN 1 ELSE 0 END) AS completed_visits,
           SUM(CASE WHEN status = 'cancelada' THEN 1 ELSE 0 END) AS cancelled_visits,
           SUM(CASE WHEN status != 'cancelada' THEN total_price_cents ELSE 0 END) AS total_spent_cents,
           MAX(appointment_date) AS last_visit_date,
           MIN(appointment_date) AS first_visit_date
         FROM appointments a
         ${whereClause}
         GROUP BY TRIM(client_phone)
         ORDER BY last_visit_date DESC, total_visits DESC
         LIMIT 200`
      )
        .bind(...binds)
        .all<ClientSummaryRow>(),
      env.DB.prepare(
        `SELECT
           COUNT(*) AS total_clients,
           SUM(CASE WHEN active_visits >= 2 THEN 1 ELSE 0 END) AS returning_clients,
           COALESCE(SUM(active_visits), 0) AS total_visits
         FROM (
           SELECT
             TRIM(client_phone) AS phone,
             SUM(CASE WHEN status != 'cancelada' THEN 1 ELSE 0 END) AS active_visits
           FROM appointments
           GROUP BY TRIM(client_phone)
         )`
      ).first<{
        total_clients: number;
        returning_clients: number;
        total_visits: number;
      }>(),
    ]);

    return NextResponse.json({
      summary: {
        total_clients: Number(summaryRow?.total_clients || 0),
        returning_clients: Number(summaryRow?.returning_clients || 0),
        total_visits: Number(summaryRow?.total_visits || 0),
      },
      clients: (listRes.results || []).map((c) => ({
        ...c,
        total_visits: Number(c.total_visits || 0),
        completed_visits: Number(c.completed_visits || 0),
        cancelled_visits: Number(c.cancelled_visits || 0),
        total_spent_cents: Number(c.total_spent_cents || 0),
      })),
    });
  } catch (err) {
    return handleApiError(err, "clients.list", request, "Error consultando historial de clientes.");
  }
}
