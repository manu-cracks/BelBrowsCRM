import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { getLimaNow, resolvePeriodRange } from "@/lib/lima-time";
import type { ExpensePaymentMethod, PeriodType } from "@/lib/types";

const ALLOWED_EXPENSE_METHODS = new Set<ExpensePaymentMethod>(["efectivo", "yape"]);

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);

    const url = new URL(request.url);
    const period = (url.searchParams.get("period") as PeriodType) || "diario";
    const date = url.searchParams.get("date") || undefined;
    const endDate = url.searchParams.get("endDate") || undefined;
    const range = resolvePeriodRange(period, date, endDate);

    const res = await env.DB.prepare(
      `SELECT e.*, u.full_name AS registered_by_name
       FROM expenses e
       LEFT JOIN users u ON u.id = e.registered_by
       WHERE e.expense_date BETWEEN ? AND ?
       ORDER BY e.expense_date DESC, e.created_at DESC`
    )
      .bind(range.startDate, range.endDate)
      .all();

    return NextResponse.json({ range, expenses: res.results ?? [] });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error consultando egresos" },
      { status: err?.message?.startsWith("NO_AUTORIZADO") ? 401 : 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);
    const body = (await request.json()) as any;
    const action = body.action || "create";
    const lima = getLimaNow();

    if (action === "create") {
      const amountCents = Math.round(Number(body.amountCents || 0));
      const description = String(body.description || "").trim();
      const category = String(body.category || "Otros").trim();
      const rawMethod = String(body.paymentMethod ?? "efectivo").trim().toLowerCase();
      if (!ALLOWED_EXPENSE_METHODS.has(rawMethod as ExpensePaymentMethod)) {
        return NextResponse.json(
          { error: "Método de pago no válido para egresos. Solo se permite Efectivo o Yape." },
          { status: 400 }
        );
      }
      const paymentMethod = rawMethod as ExpensePaymentMethod;
      const expenseDate = body.expenseDate || lima.dateStr;

      if (!description || amountCents <= 0) {
        return NextResponse.json(
          { error: "Descripción y monto mayor a cero son obligatorios." },
          { status: 400 }
        );
      }

      const id = `exp-${crypto.randomUUID()}`;
      await env.DB.prepare(
        `INSERT INTO expenses (
          id, expense_date, category, description, amount_cents, payment_method,
          status, registered_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVO', ?, ?)`
      )
        .bind(id, expenseDate, category, description, amountCents, paymentMethod, user.id, lima.isoLima)
        .run();

      const created = await env.DB.prepare("SELECT * FROM expenses WHERE id = ?").bind(id).first();
      return NextResponse.json({ success: true, expense: created });
    }

    if (action === "request_void") {
      const reason = String(body.reason || "").trim();
      if (!reason) {
        return NextResponse.json(
          { error: "El motivo de anulación es obligatorio." },
          { status: 400 }
        );
      }
      await env.DB.prepare(
        `UPDATE expenses
         SET deletion_requested = 1, deletion_request_reason = ?, deletion_requested_by = ?
         WHERE id = ? AND status = 'ACTIVO'`
      )
        .bind(reason, user.id, body.expenseId)
        .run();
      return NextResponse.json({ success: true });
    }

    if (action === "reject_void") {
      if (user.role !== "admin") {
        return NextResponse.json({ error: "Solo admin puede rechazar solicitudes." }, { status: 403 });
      }
      await env.DB.prepare(
        "UPDATE expenses SET deletion_requested = 0, deletion_request_reason = NULL, deletion_requested_by = NULL WHERE id = ?"
      )
        .bind(body.expenseId)
        .run();
      return NextResponse.json({ success: true });
    }

    if (action === "void") {
      if (user.role !== "admin") {
        return NextResponse.json(
          { error: "Solo la Administradora puede anular egresos definitivamente." },
          { status: 403 }
        );
      }
      const reason = String(body.reason || "Anulado por administración").trim();
      await env.DB.prepare(
        `UPDATE expenses
         SET status = 'ANULADO',
             deletion_requested = 0,
             void_reason = ?,
             voided_by = ?,
             voided_at = ?
         WHERE id = ?`
      )
        .bind(reason, user.id, lima.isoLima, body.expenseId)
        .run();
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Acción no soportada." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error procesando egreso" },
      { status: 400 }
    );
  }
}
