"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, TrendingDown, X } from "lucide-react";
import { formatSoles, solesToCents } from "@/lib/finance-math";
import { getLimaNow } from "@/lib/lima-time";
import type { ExpensePaymentMethod, PeriodType, UserRole } from "@/lib/types";

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  efectivo: "Efectivo",
  yape: "Yape",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
};

export default function CajaPage() {
  const [period, setPeriod] = useState<PeriodType>("diario");
  const [date, setDate] = useState(() => getLimaNow().dateStr);
  const [userRole, setUserRole] = useState<UserRole>("recepcionista");
  const [expenses, setExpenses] = useState<any[]>([]);
  const [rangeLabel, setRangeLabel] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const [category, setCategory] = useState("Insumos Urgentes");
  const [description, setDescription] = useState("");
  const [amountSoles, setAmountSoles] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>("efectivo");

  const [voidTarget, setVoidTarget] = useState<any | null>(null);
  const [voidReason, setVoidReason] = useState("");

  const loadExpenses = useCallback(async () => {
    const [meRes, expRes] = await Promise.all([
      fetch("/api/auth/me", { cache: "no-store" }),
      fetch(`/api/expenses?period=${period}&date=${date}`, { cache: "no-store" }),
    ]);
    if (meRes.ok) {
      const me = (await meRes.json()) as { user: { role: UserRole } };
      setUserRole(me.user.role);
    }
    if (expRes.ok) {
      const data = (await expRes.json()) as { expenses: any[]; range: { label: string } };
      setExpenses(data.expenses || []);
      setRangeLabel(data.range?.label || "");
    }
  }, [period, date]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        expenseDate: date,
        category,
        description,
        amountCents: solesToCents(amountSoles),
        paymentMethod,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback(data.error || "No se pudo registrar el egreso.");
      return;
    }
    setDescription("");
    setAmountSoles("");
    setPaymentMethod("efectivo");
    setFeedback("Egreso operativo registrado.");
    loadExpenses();
  };

  const handleVoidOrRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    const action = userRole === "admin" ? "void" : "request_void";
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        expenseId: voidTarget.id,
        reason: voidReason,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback(data.error || "Error procesando anulación.");
      return;
    }
    setVoidTarget(null);
    setVoidReason("");
    setFeedback(
      userRole === "admin"
        ? "Egreso anulado con auditoría."
        : "Solicitud de anulación enviada a la Dueña."
    );
    loadExpenses();
  };

  const activeExpenses = expenses.filter((e) => e.status === "ACTIVO");
  const activeTotal = activeExpenses.reduce((acc, e) => acc + Number(e.amount_cents || 0), 0);
  const activeCashTotal = activeExpenses
    .filter((e) => e.payment_method === "efectivo")
    .reduce((acc, e) => acc + Number(e.amount_cents || 0), 0);
  const activeYapeTotal = activeExpenses
    .filter((e) => e.payment_method === "yape")
    .reduce((acc, e) => acc + Number(e.amount_cents || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="eyebrow mb-2">Finanzas</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal text-ink tracking-tight">Caja y Egresos Operativos</h1>
          <p className="text-xs text-sub">
            Periodo: <strong className="text-plum-soft">{rangeLabel}</strong> · Total egresos activos:{" "}
            <strong className="text-rose-600">{formatSoles(activeTotal)}</strong>{" "}
            <span className="text-mute">
              (Efectivo: {formatSoles(activeCashTotal)} · Yape: {formatSoles(activeYapeTotal)})
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(["diario", "quincenal", "mensual"] as PeriodType[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize cursor-pointer ${
                period === p
                  ? "bg-plum text-paper font-medium"
                  : "bg-card border border-line text-body"
              }`}
            >
              {p}
            </button>
          ))}
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-ink"
          />
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-lilac border border-plum/40 text-xs text-plum flex justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <form
          onSubmit={handleCreate}
          className="bg-card border border-line rounded-2xl p-5 space-y-3 h-fit shadow-soft"
        >
          <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink flex items-center gap-2">
            <Plus className="w-4 h-4 text-plum" />
            Registrar Egreso del Día
          </h2>
          <div>
            <label className="text-[11px] text-sub block mb-1">Categoría</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            >
              <option value="Insumos Urgentes">Insumos Urgentes</option>
              <option value="Almuerzos Personal">Almuerzos Personal</option>
              <option value="Servicios Básicos">Servicios Básicos</option>
              <option value="Mantenimiento">Mantenimiento</option>
              <option value="Otros">Otros</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] text-sub block mb-1">Descripción del gasto</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej. Compra de algodón y acetona"
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] text-sub block mb-1">Monto (S/)</label>
              <input
                type="number"
                min="0.5"
                step="0.1"
                required
                value={amountSoles}
                onChange={(e) => setAmountSoles(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink tabular-nums"
              />
            </div>
            <div>
              <label className="text-[11px] text-sub block mb-1">Método de pago</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
                className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              >
                <option value="efectivo">Efectivo</option>
                <option value="yape">Yape</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer"
          >
            Guardar Egreso
          </button>
        </form>

        <div className="lg:col-span-2 bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft">
          <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink flex items-center gap-2">
            <TrendingDown className="w-4 h-4 text-rose-600" />
            Historial de Egresos ({expenses.length})
          </h2>
          <div className="space-y-2">
            {expenses.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-12 px-4 rounded-xl bg-paper/60 border border-dashed border-line gap-2">
                <TrendingDown className="w-6 h-6 text-sub" />
                <div className="text-sm font-medium text-ink">Sin egresos en este período</div>
                <p className="text-xs text-sub max-w-xs">
                  Los gastos operativos que registres en efectivo o Yape aparecerán listados aquí.
                </p>
              </div>
            ) : (
              expenses.map((exp) => (
              <div
                key={exp.id}
                className={`p-3.5 rounded-xl bg-paper border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                  exp.status === "ANULADO" ? "border-rose-100 opacity-60" : "border-line"
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-line text-body">
                      {exp.category}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-medium ${
                        exp.payment_method === "yape"
                          ? "bg-purple-500/20 text-purple-700"
                          : "bg-emerald-500/20 text-emerald-700"
                      }`}
                    >
                      {PAYMENT_METHOD_LABELS[exp.payment_method] ?? exp.payment_method}
                    </span>
                    <span className="text-mute">{exp.expense_date}</span>
                    {exp.status === "ANULADO" && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-700 font-medium">
                        ANULADO
                      </span>
                    )}
                    {exp.deletion_requested === 1 && exp.status === "ACTIVO" && (
                      <span className="px-2 py-0.5 rounded bg-plum/20 text-plum-soft font-medium">
                        Anulación Solicitada
                      </span>
                    )}
                  </div>
                  <div className={`font-medium text-ink ${exp.status === "ANULADO" ? "line-through text-sub" : ""}`}>
                    {exp.description}
                  </div>
                  {exp.void_reason && (
                    <div className="text-[11px] text-rose-700">Motivo anulación: {exp.void_reason}</div>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span
                    className={`font-medium text-sm tabular-nums ${
                      exp.status === "ANULADO" ? "line-through text-sub" : "text-rose-600"
                    }`}
                  >
                    {formatSoles(exp.amount_cents)}
                  </span>
                  {exp.status === "ACTIVO" && (
                    <button
                      type="button"
                      onClick={() => setVoidTarget(exp)}
                      className="p-1.5 rounded-lg bg-card hover:bg-rose-50 text-sub hover:text-rose-700 cursor-pointer"
                      title={
                        userRole === "admin"
                          ? "Anular egreso definitivamente"
                          : "Solicitar anulación a Dueña"
                      }
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              ))
            )}
          </div>
        </div>
      </div>

      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleVoidOrRequest}
            className="bg-card border border-rose-500/40 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-soft"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-display text-xl font-normal text-rose-700">
                {userRole === "admin"
                  ? "Anular Egreso Definitivamente"
                  : "Solicitar Anulación de Egreso"}
              </h3>
              <button type="button" onClick={() => setVoidTarget(null)} className="text-sub">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-body">
              {voidTarget.description} — <strong>{formatSoles(voidTarget.amount_cents)}</strong>
            </div>
            <textarea
              required
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Motivo obligatorio..."
              className="w-full p-3 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-card font-medium text-xs cursor-pointer"
            >
              {userRole === "admin" ? "Confirmar Anulación" : "Enviar Solicitud a Admin"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
