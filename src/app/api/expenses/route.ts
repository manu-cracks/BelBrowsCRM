import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { recordAuditLog } from "@/lib/audit";
import { calculateCardSurchargeCents, isWholeSolesCents } from "@/lib/finance-math";
import { AppError, handleApiError } from "@/lib/http-error";
import { invalidateDashboardCache } from "@/lib/kv-cache";
import { getLimaNow, isValidIsoDate, resolvePeriodRange } from "@/lib/lima-time";
import { isAdminRole, type ExpensePaymentMethod, type PeriodType } from "@/lib/types";

const ALLOWED_EXPENSE_METHODS = new Set<ExpensePaymentMethod>(["efectivo", "yape", "tarjeta"]);

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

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
       ORDER BY e.expense_date DESC, e.created_at DESC
       LIMIT 500`
    )
      .bind(range.startDate, range.endDate)
      .all();

    return NextResponse.json({ range, expenses: res.results ?? [] });
  } catch (err) {
    return handleApiError(err, "expenses.get", request, "Error consultando egresos.");
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppError("Cuerpo de solicitud inválido.", 400);
    }
    const action = String(body.action || "create");
    const lima = getLimaNow();

    if (action === "create") {
      const amountCents = Math.round(Number(body.amountCents || 0));
      const description = String(body.description || "").trim().slice(0, 300);
      const category = String(body.category || "Otros").trim().slice(0, 80);
      const rawMethod = String(body.paymentMethod ?? "efectivo").trim().toLowerCase();
      if (!ALLOWED_EXPENSE_METHODS.has(rawMethod as ExpensePaymentMethod)) {
        throw new AppError(
          "Método de pago no válido para egresos. Solo se permite Efectivo, Yape o Tarjeta.",
          400
        );
      }
      const paymentMethod = rawMethod as ExpensePaymentMethod;
      const rawDate = body.expenseDate ? String(body.expenseDate) : lima.dateStr;
      if (!isValidIsoDate(rawDate)) {
        throw new AppError("Fecha de egreso inválida (usa formato YYYY-MM-DD).", 400);
      }

      if (!description || !Number.isFinite(amountCents) || amountCents <= 0) {
        throw new AppError("Descripción y monto mayor a cero son obligatorios.", 400);
      }
      if (!isWholeSolesCents(amountCents)) {
        throw new AppError("El monto base del egreso debe ser un número entero en Soles, sin decimales.", 400);
      }

      // Si el egreso se paga con tarjeta, aplicamos automáticamente el recargo configurado (3% por defecto)
      let surchargeCents = 0;
      if (paymentMethod === "tarjeta") {
        const cfg = await env.DB.prepare("SELECT card_surcharge_pct FROM salon_config WHERE id = 1")
          .first<{ card_surcharge_pct: number }>();
        const pct = Number(cfg?.card_surcharge_pct ?? 3.0);
        surchargeCents = calculateCardSurchargeCents(amountCents, pct);
      }
      const finalAmountCents = amountCents + surchargeCents;

      const id = `exp-${crypto.randomUUID()}`;
      await env.DB.prepare(
        `INSERT INTO expenses (
          id, expense_date, category, description, amount_cents, payment_method,
          status, registered_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVO', ?, ?)`
      )
        .bind(id, rawDate, category, description, finalAmountCents, paymentMethod, user.id, lima.isoLima)
        .run();

      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "expenses.create",
        entityType: "expenses",
        entityId: id,
        details: { baseAmountCents: amountCents, surchargeCents, amountCents: finalAmountCents, paymentMethod, category },
        request,
      });

      const created = await env.DB.prepare("SELECT * FROM expenses WHERE id = ?").bind(id).first();
      await invalidateDashboardCache(env.BELL_PRO_KV);
      return NextResponse.json({ success: true, expense: created });
    }

    if (action === "request_void") {
      const reason = String(body.reason || "").trim().slice(0, 300);
      if (!reason) {
        throw new AppError("El motivo de anulación es obligatorio.", 400);
      }
      await env.DB.prepare(
        `UPDATE expenses
         SET deletion_requested = 1, deletion_request_reason = ?, deletion_requested_by = ?
         WHERE id = ? AND status = 'ACTIVO'`
      )
        .bind(reason, user.id, String(body.expenseId || ""))
        .run();
      return NextResponse.json({ success: true });
    }

    if (action === "reject_void") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo admin puede rechazar solicitudes.", 403);
      }
      await env.DB.prepare(
        "UPDATE expenses SET deletion_requested = 0, deletion_request_reason = NULL, deletion_requested_by = NULL WHERE id = ?"
      )
        .bind(String(body.expenseId || ""))
        .run();
      return NextResponse.json({ success: true });
    }

    if (action === "void") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo la Administradora puede anular egresos definitivamente.", 403);
      }
      const reason = String(body.reason || "Anulado por administración").trim().slice(0, 300);
      await env.DB.prepare(
        `UPDATE expenses
         SET status = 'ANULADO',
             deletion_requested = 0,
             void_reason = ?,
             voided_by = ?,
             voided_at = ?
         WHERE id = ?`
      )
        .bind(reason, user.id, lima.isoLima, String(body.expenseId || ""))
        .run();
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "expenses.void",
        entityType: "expenses",
        entityId: String(body.expenseId || ""),
        details: { reason },
        request,
      });
      await invalidateDashboardCache(env.BELL_PRO_KV);
      return NextResponse.json({ success: true });
    }

    throw new AppError("Acción no soportada.", 400);
  } catch (err) {
    return handleApiError(err, "expenses.post", request, "Error procesando egreso.");
  }
}
