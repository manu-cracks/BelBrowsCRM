"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Banknote, Copy, CreditCard, Plus, Search, Smartphone, Trash2, TrendingDown, X } from "lucide-react";
import { calculateCardSurchargeCents, formatSoles, formatSolesExact, solesToCents } from "@/lib/finance-math";
import { ToastBanner } from "@/components/ToastBanner";
import { getLimaNow } from "@/lib/lima-time";
import { isAdminRole, type ExpensePaymentMethod, type PeriodType, type UserRole } from "@/lib/types";

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  efectivo: "Efectivo",
  yape: "Yape",
  tarjeta: "Tarjeta (+3%)",
  mixto: "Mixto",
};

const EXPENSE_CATEGORIES = [
  "Insumos Urgentes",
  "Almuerzos Personal",
  "Servicios Básicos",
  "Mantenimiento",
  "Otros",
] as const;

export default function CajaPage() {
  const [period, setPeriod] = useState<PeriodType>("diario");
  const [date, setDate] = useState(() => getLimaNow().dateStr);
  const [userRole, setUserRole] = useState<UserRole>("recepcionista");
  const [expenses, setExpenses] = useState<any[]>([]);
  const [rangeLabel, setRangeLabel] = useState("");
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [category, setCategory] = useState<string>("Insumos Urgentes");
  const [description, setDescription] = useState("");
  const [amountSoles, setAmountSoles] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>("efectivo");

  // Filtros del historial
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMethod, setFilterMethod] = useState<"todos" | "efectivo" | "yape" | "tarjeta">("todos");
  const [filterStatus, setFilterStatus] = useState<"todos" | "ACTIVO" | "ANULADO">("todos");
  const [filterCategory, setFilterCategory] = useState<string>("todas");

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
      setFeedback({ type: "err", text: data.error || "No se pudo registrar el egreso." });
      return;
    }
    setDescription("");
    setAmountSoles("");
    setPaymentMethod("efectivo");
    setFeedback({ type: "ok", text: "Egreso operativo registrado correctamente." });
    loadExpenses();
  };

  const handleVoidOrRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    const action = isAdminRole(userRole) ? "void" : "request_void";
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
      setFeedback({ type: "err", text: data.error || "Error procesando anulación." });
      return;
    }
    setVoidTarget(null);
    setVoidReason("");
    setFeedback({
      type: "ok",
      text:
        isAdminRole(userRole)
          ? "Egreso anulado con auditoría."
          : "Solicitud de anulación enviada a la Dueña.",
    });
    loadExpenses();
  };

  const activeExpenses = useMemo(
    () => expenses.filter((e) => e.status === "ACTIVO"),
    [expenses]
  );
  const activeTotal = useMemo(
    () => activeExpenses.reduce((acc, e) => acc + Number(e.amount_cents || 0), 0),
    [activeExpenses]
  );
  const activeCashTotal = useMemo(
    () =>
      activeExpenses
        .filter((e) => e.payment_method === "efectivo")
        .reduce((acc, e) => acc + Number(e.amount_cents || 0), 0),
    [activeExpenses]
  );
  const activeYapeTotal = useMemo(
    () =>
      activeExpenses
        .filter((e) => e.payment_method === "yape")
        .reduce((acc, e) => acc + Number(e.amount_cents || 0), 0),
    [activeExpenses]
  );

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of activeExpenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + Number(e.amount_cents || 0));
    }
    return Array.from(map.entries())
      .map(([name, cents]) => ({ name, cents }))
      .sort((a, b) => b.cents - a.cents);
  }, [activeExpenses]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenses.filter((e) => {
      if (filterMethod !== "todos" && e.payment_method !== filterMethod) return false;
      if (filterStatus !== "todos" && e.status !== filterStatus) return false;
      if (filterCategory !== "todas" && e.category !== filterCategory) return false;
      if (q) {
        const hay = `${e.description} ${e.category} ${e.expense_date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expenses, searchQuery, filterMethod, filterStatus, filterCategory]);

  const handleCopySummary = async () => {
    const lines = [
      `🔴 *BEL BROWS — RENDICIÓN DE EGRESOS*`,
      `📅 Periodo: ${rangeLabel || date}`,
      `────────────────────`,
      `Total Egresos Activos (${activeExpenses.length}): *${formatSoles(activeTotal)}*`,
      `• Efectivo: ${formatSoles(activeCashTotal)}`,
      `• Yape: ${formatSoles(activeYapeTotal)}`,
      ...(activeExpenses.length > 0
        ? [
            `────────────────────`,
            ...activeExpenses.slice(0, 20).map(
              (e) =>
                `• ${e.expense_date} | ${e.category}: ${e.description} — *${formatSoles(e.amount_cents)}* (${PAYMENT_METHOD_LABELS[e.payment_method] ?? e.payment_method})`
            ),
          ]
        : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setFeedback({ type: "ok", text: "Rendición de egresos copiada para WhatsApp." });
    } catch {
      setFeedback({ type: "err", text: "No se pudo copiar al portapapeles." });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="eyebrow mb-2">Finanzas</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal text-ink tracking-tight">
            Caja y Egresos Operativos
          </h1>
          <p className="text-xs text-sub">
            Periodo activo: <strong className="text-plum-soft">{rangeLabel}</strong> · Solo Efectivo o Yape en Soles enteros
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="p-[3px] rounded-full bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
            <div className="flex items-center p-0.5 rounded-full border border-[#e3d6c4] bg-[#fffdfb]">
              {(["diario", "quincenal", "mensual"] as PeriodType[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium capitalize cursor-pointer transition ${
                    period === p
                      ? "bg-plum text-paper shadow-soft"
                      : "text-body hover:text-plum"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <div className="p-[3px] rounded-full bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-[#fffdfb] border border-[#e3d6c4] text-xs text-ink outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f4fcf6] hover:bg-[#e5f6eb] border border-[#a9d7ba] text-[#15803d] text-xs font-medium shadow-soft cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copiar WhatsApp</span>
          </button>
        </div>
      </div>

      {feedback && (
        <ToastBanner
          type={feedback.type}
          text={feedback.text}
          onClose={() => setFeedback(null)}
        />
      )}

      {/* Franja KPI de Egresos con semáforo visual (Rojo intenso, Verde Efectivo, Morado Yape) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 border border-[#e0a6a6] shadow-soft">
          <div className="rounded-[16px] border border-[#f5b8b8] bg-gradient-to-br from-[#fff6f6] via-[#ffeded] to-[#fee2e2] p-4">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#b91c1c]">
              Total Egresos Activos ({activeExpenses.length})
            </div>
            <div className="font-display text-3xl font-medium text-[#dc2626] tabular-nums mt-1">
              {formatSoles(activeTotal)}
            </div>
          </div>
        </div>

        <div className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 border border-[#a9d7ba] shadow-soft">
          <div className="rounded-[16px] border border-[#c6e8d2] bg-gradient-to-br from-[#f4fcf6] via-[#ecf9f0] to-[#e1f5e8] p-4">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#15803d] flex items-center gap-1.5">
              <Banknote className="w-3.5 h-3.5" />
              Salidas en Efectivo
            </div>
            <div className="font-display text-3xl text-[#14532d] tabular-nums mt-1">
              {formatSoles(activeCashTotal)}
            </div>
          </div>
        </div>

        <div className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 border border-[#cfaee6] shadow-soft">
          <div className="rounded-[16px] border border-[#dfc5f0] bg-gradient-to-br from-[#faf5fd] via-[#f4e9fb] to-[#ecddf7] p-4">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#742284] flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5" />
              Salidas en Yape
            </div>
            <div className="font-display text-3xl text-[#5b1a68] tabular-nums mt-1">
              {formatSoles(activeYapeTotal)}
            </div>
          </div>
        </div>
      </div>

      {/* Desglose rápido por Categoría de Gasto */}
      {byCategory.length > 0 && (
        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-4 space-y-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-sub">
              Distribución de Gastos por Categoría
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {byCategory.map((cat) => {
                const pct = activeTotal > 0 ? Math.round((cat.cents / activeTotal) * 100) : 0;
                return (
                  <div
                    key={cat.name}
                    className="px-3 py-2 rounded-xl bg-[#faf6f2] border border-[#e5dac9] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink truncate">{cat.name}</span>
                      <span className="font-semibold text-[#b91c1c] tabular-nums shrink-0">
                        {formatSoles(cat.cents)} <span className="text-[10px] text-sub">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#efe4e4] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#dc2626]/80 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Formulario Nuevo Egreso (doble marco champagne) */}
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft h-fit">
          <form
            onSubmit={handleCreate}
            className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-3.5"
          >
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2 border-b border-[#e5dac9] pb-2.5">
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
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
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
            <div>
              <label className="text-[11px] text-sub block mb-1">Monto entero (S/)</label>
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                required
                value={amountSoles}
                onChange={(e) => setAmountSoles(e.target.value)}
                placeholder="Ej. 20"
                className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-sm font-medium text-ink tabular-nums"
              />
            </div>
            <div>
              <label className="text-[11px] text-sub block mb-1.5">Método de pago</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod("efectivo")}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
                    paymentMethod === "efectivo"
                      ? "bg-[#15803d] text-white border-[#15803d] shadow-soft"
                      : "bg-[#f4fcf6] text-[#15803d] border-[#a9d7ba]"
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>Efectivo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod("yape")}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
                    paymentMethod === "yape"
                      ? "bg-[#742284] text-white border-[#742284] shadow-soft"
                      : "bg-[#faf5fd] text-[#742284] border-[#cfaee6]"
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Yape</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod("tarjeta")}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
                    paymentMethod === "tarjeta"
                      ? "bg-[#0369a1] text-white border-[#0369a1] shadow-soft"
                      : "bg-[#f0f9ff] text-[#0369a1] border-[#93c5fd]"
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Tarjeta +3%</span>
                </button>
              </div>
              {paymentMethod === "tarjeta" && solesToCents(amountSoles || "0") > 0 && (() => {
                const base = solesToCents(amountSoles || "0");
                const surcharge = calculateCardSurchargeCents(base, 3.0);
                return (
                  <div className="mt-2 rounded-xl bg-[#f0f9ff] border border-[#93c5fd] px-3 py-2 text-xs text-[#075985] space-y-0.5 tabular-nums">
                    <div className="flex justify-between">
                      <span>Base:</span>
                      <strong>{formatSoles(base)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Recargo Tarjeta (+3%):</span>
                      <strong>+ {formatSolesExact(surcharge)}</strong>
                    </div>
                    <div className="flex justify-between border-t border-[#bae6fd] pt-1 font-bold text-[#0369a1]">
                      <span>Total a registrar:</span>
                      <span>{formatSolesExact(base + surcharge)}</span>
                    </div>
                  </div>
                );
              })()}
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer shadow-soft"
            >
              Guardar Egreso
            </button>
          </form>
        </div>

        {/* Historial de Egresos con buscador y filtros */}
        <div className="lg:col-span-2 p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5dac9] pb-2.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                <TrendingDown className="w-4 h-4 text-[#dc2626]" />
                Historial de Egresos ({filteredExpenses.length})
              </h2>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-sub absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar gasto..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-paper border border-line text-xs text-ink outline-none focus:border-plum"
                />
              </div>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                aria-label="Filtrar categoría"
                className="px-2.5 py-1.5 rounded-xl bg-paper border border-line text-xs text-ink"
              >
                <option value="todas">Todas las categorías</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={filterMethod}
                onChange={(e) => setFilterMethod(e.target.value as "todos" | "efectivo" | "yape" | "tarjeta")}
                aria-label="Filtrar método"
                className="px-2.5 py-1.5 rounded-xl bg-paper border border-line text-xs text-ink"
              >
                <option value="todos">Todos los métodos</option>
                <option value="efectivo">Solo Efectivo</option>
                <option value="yape">Solo Yape</option>
                <option value="tarjeta">Solo Tarjeta (+3%)</option>
              </select>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as "todos" | "ACTIVO" | "ANULADO")}
                aria-label="Filtrar estado"
                className="px-2.5 py-1.5 rounded-xl bg-paper border border-line text-xs text-ink"
              >
                <option value="todos">Todos los estados</option>
                <option value="ACTIVO">Solo Activos</option>
                <option value="ANULADO">Solo Anulados</option>
              </select>
            </div>

            <div className="space-y-2">
              {filteredExpenses.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-center py-12 px-4 rounded-xl bg-[#faf6f2] border border-dashed border-[#d9cbb7] gap-2">
                  <TrendingDown className="w-6 h-6 text-sub" />
                  <div className="text-sm font-medium text-ink">
                    {expenses.length === 0
                      ? "Sin egresos en este período"
                      : "Ningún egreso coincide con los filtros"}
                  </div>
                  <p className="text-xs text-sub max-w-xs">
                    Los gastos operativos que registres en efectivo o Yape aparecerán listados aquí.
                  </p>
                </div>
              ) : (
                filteredExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                      exp.status === "ANULADO"
                        ? "bg-rose-50/40 border-rose-200 opacity-60"
                        : "bg-[#faf6f2] border-[#e5dac9]"
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-line text-body font-medium">
                          {exp.category}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            exp.payment_method === "yape"
                              ? "bg-[#f4e9fb] text-[#742284]"
                              : exp.payment_method === "tarjeta"
                                ? "bg-[#e0f2fe] text-[#0369a1]"
                                : "bg-[#e7f7ed] text-[#15803d]"
                          }`}
                        >
                          {PAYMENT_METHOD_LABELS[exp.payment_method] ?? exp.payment_method}
                        </span>
                        <span className="text-sub tabular-nums">{exp.expense_date}</span>
                        {exp.status === "ANULADO" && (
                          <span className="px-2 py-0.5 rounded bg-[#feecec] text-[#b91c1c] font-semibold">
                            ANULADO
                          </span>
                        )}
                        {exp.deletion_requested === 1 && exp.status === "ACTIVO" && (
                          <span className="px-2 py-0.5 rounded bg-[#fef3c7] text-[#b45309] font-medium">
                            Anulación Solicitada
                          </span>
                        )}
                      </div>
                      <div
                        className={`font-medium text-ink ${
                          exp.status === "ANULADO" ? "line-through text-sub" : ""
                        }`}
                      >
                        {exp.description}
                      </div>
                      {exp.void_reason && (
                        <div className="text-[11px] text-[#b91c1c]">
                          Motivo anulación: {exp.void_reason}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <span
                        className={`font-semibold text-sm tabular-nums ${
                          exp.status === "ANULADO" ? "line-through text-sub" : "text-[#dc2626]"
                        }`}
                      >
                        {formatSoles(exp.amount_cents)}
                      </span>
                      {exp.status === "ACTIVO" && (
                        <button
                          type="button"
                          onClick={() => setVoidTarget(exp)}
                          className="p-1.5 rounded-lg bg-card hover:bg-[#feecec] text-sub hover:text-[#b91c1c] cursor-pointer"
                          title={
                            isAdminRole(userRole)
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
      </div>

      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleVoidOrRequest}
            className="bg-card border border-rose-500/40 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-soft"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-display text-xl font-normal text-rose-700">
                {isAdminRole(userRole)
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
              {isAdminRole(userRole) ? "Confirmar Anulación" : "Enviar Solicitud a Admin"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
