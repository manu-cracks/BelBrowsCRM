"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  Banknote,
  CalendarCheck,
  Check,
  CreditCard,
  DollarSign,
  RefreshCw,
  Scissors,
  ShoppingCart,
  Smartphone,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { formatSoles } from "@/lib/finance-math";
import { getCategoryVisual } from "@/lib/category-theme";
import { AnimatedSoles } from "@/components/AnimatedSoles";
import { ToastBanner } from "@/components/ToastBanner";
import type { DashboardSummary, PeriodType, UserRole } from "@/lib/types";

function getLimaGreeting(): string {
  try {
    const hourStr = new Date().toLocaleTimeString("en-GB", {
      timeZone: "America/Lima",
      hour: "2-digit",
      hour12: false,
    });
    const h = Number(hourStr);
    if (h < 12) return "Buenos días";
    if (h < 19) return "Buenas tardes";
    return "Buenas noches";
  } catch {
    return "Resumen del día";
  }
}

export function DashboardClient({
  initialSummary,
  userRole,
}: {
  initialSummary: DashboardSummary;
  userRole: UserRole;
}) {
  const [summary, setSummary] = useState<DashboardSummary>(initialSummary);
  const [period, setPeriod] = useState<PeriodType>("diario");
  const [exactDate, setExactDate] = useState<string>(initialSummary.dateRange.startDate);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const fetchSummary = useCallback(
    async (nextPeriod: PeriodType = period, nextDate: string = exactDate) => {
      setLoading(true);
      setFetchError(null);
      try {
        const qs = new URLSearchParams({ period: nextPeriod, date: nextDate });
        const res = await fetch(`/api/dashboard?${qs.toString()}`, { cache: "no-store" });
        if (res.status === 401 && typeof window !== "undefined") {
          window.location.href = "/login";
          return;
        }
        if (!res.ok) {
          setFetchError("No se pudo actualizar el resumen. Verifica tu conexión.");
          return;
        }
        const data = (await res.json()) as DashboardSummary;
        setSummary(data);
      } catch {
        setFetchError("Sin conexión con el servidor. Los datos mostrados pueden estar desactualizados.");
      } finally {
        setLoading(false);
      }
    },
    [period, exactDate]
  );

  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      fetchSummary();
    }, 30000);
    return () => clearInterval(id);
  }, [fetchSummary]);

  const handlePeriodChange = (p: PeriodType) => {
    setPeriod(p);
    fetchSummary(p, exactDate);
  };

  const handleDateChange = (d: string) => {
    setExactDate(d);
    setPeriod("diario");
    fetchSummary("diario", d);
  };

  const handleServiceDeletionDecision = async (
    appointmentId: string,
    serviceItemId: string,
    approve: boolean
  ) => {
    const key = `srv:${serviceItemId}`;
    if (busyKey) return;
    setBusyKey(key);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/appointments/${appointmentId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: approve ? "approve_extorno" : "reject_service_deletion",
          serviceItemId,
        }),
      });
      if (res.status === 401 && typeof window !== "undefined") {
        window.location.href = "/login";
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setActionMsg(data.error || "No se pudo procesar la solicitud.");
      } else {
        setActionMsg(
          approve
            ? "Extorno ejecutado: servicio eliminado y saldo redistribuido."
            : "Solicitud de eliminación rechazada."
        );
        fetchSummary();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleExpenseVoidDecision = async (
    expenseId: string,
    approve: boolean,
    reason?: string
  ) => {
    const key = `exp:${expenseId}`;
    if (busyKey) return;
    setBusyKey(key);
    setActionMsg(null);
    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: approve ? "void" : "reject_void",
          expenseId,
          reason: reason || "Aprobado por administración",
        }),
      });
      if (res.status === 401 && typeof window !== "undefined") {
        window.location.href = "/login";
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setActionMsg(data.error || "Error procesando egreso.");
      } else {
        setActionMsg(approve ? "Egreso anulado en caja." : "Solicitud de anulación rechazada.");
        fetchSummary();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const totalAlerts =
    summary.alerts.lowStockProducts.length +
    summary.alerts.serviceDeletionRequests.length +
    summary.alerts.expenseDeletionRequests.length;

  return (
    <div className="space-y-6">
      {fetchError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{fetchError}</span>
          <button
            type="button"
            onClick={() => fetchSummary()}
            className="shrink-0 rounded-xl bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800 cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      )}
      {/* Header & Filtros */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-5">
        <div>
          <div className="eyebrow mb-2">{getLimaGreeting()} · Resumen ejecutivo</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal text-ink tracking-tight">
            Dashboard Consolidado en Tiempo Real
          </h1>
          <p className="text-[13px] text-sub mt-2 font-light">
            Periodo activo: <span className="text-plum font-medium">{summary.dateRange.label}</span> · Zona horaria America/Lima
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center p-1 rounded-full bg-card border border-line shadow-soft">
          {(["diario", "quincenal", "mensual"] as PeriodType[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => handlePeriodChange(p)}
              className={`px-4 py-1.5 rounded-full text-xs capitalize tracking-[0.04em] transition cursor-pointer ${
                period === p
                  ? "bg-plum text-paper"
                  : "text-body hover:text-plum"
              }`}
            >
              {p === "diario" ? "Hoy / Día" : p}
            </button>
          ))}
          </div>
          <input
            type="date"
            value={exactDate}
            onChange={(e) => handleDateChange(e.target.value)}
            className="px-3.5 py-2 rounded-full bg-card border border-line text-xs text-ink outline-none focus:border-plum shadow-soft"
          />
          <button
            type="button"
            onClick={() => fetchSummary()}
            className="p-2.5 rounded-full bg-card border border-line text-plum hover:bg-lilac transition cursor-pointer shadow-soft"
            title="Actualizar métricas"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {actionMsg && (
        <ToastBanner
          type="ok"
          text={actionMsg}
          onClose={() => setActionMsg(null)}
        />
      )}

      {/* 1. KPIs Financieros del Día */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div
          className="bg-card border border-line rounded-2xl p-4 space-y-2 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-float animate-fade-up"
          style={{ animationDelay: "0ms" }}
        >
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.2em] text-sub">
            <span>Citas del Periodo</span>
            <CalendarCheck className="w-4 h-4 text-sky-600" />
          </div>
          <div className="font-display text-3xl font-normal text-ink tabular-nums">
            {summary.kpis.confirmedAppointmentsCount}
            <span className="text-xs font-normal text-mute ml-2">
              confirmadas / {summary.kpis.appointmentsCount} totales
            </span>
          </div>
          <div className="text-[11px] text-sub tabular-nums">
            Por cobrar en citas: <span className="text-plum-soft font-medium">{formatSoles(summary.kpis.pendingBalanceCents)}</span>
          </div>
        </div>

        <div
          className="bg-card border border-line rounded-2xl p-4 space-y-2 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-float animate-fade-up"
          style={{ animationDelay: "50ms" }}
        >
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.2em] text-sub">
            <span>Ingresos Totales (Neto)</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-display text-3xl font-normal text-emerald-600 tabular-nums">
            <AnimatedSoles cents={summary.kpis.totalIncomeCents} />
          </div>
          <div className="text-[11px] text-sub tabular-nums">
            Salón &amp; Spa {formatSoles(summary.kpis.salonSpaIncomeCents)} + Micro {formatSoles(summary.kpis.micropigmentationIncomeCents)}
          </div>
        </div>

        <div
          className="bg-card border border-line rounded-2xl p-4 space-y-2 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-float animate-fade-up"
          style={{ animationDelay: "100ms" }}
        >
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.2em] text-sub">
            <span>Egresos Activos</span>
            <TrendingDown className="w-4 h-4 text-rose-600" />
          </div>
          <div className="font-display text-3xl font-normal text-rose-600 tabular-nums">
            <AnimatedSoles cents={summary.kpis.expensesTotalCents} />
          </div>
          <div className="text-[11px] text-sub tabular-nums">
            {summary.kpis.expensesCount} gastos registrados (excluye anulados)
          </div>
        </div>

        <div
          className="bg-gradient-to-br from-lilac via-card to-emerald-50/70 border border-plum/30 rounded-2xl p-4 space-y-2 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-float animate-fade-up"
          style={{ animationDelay: "150ms" }}
        >
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.2em] text-plum font-medium">
            <span>Ganancia Neta Real</span>
            <DollarSign className="w-4 h-4 text-plum" />
          </div>
          <div className="font-display text-3xl font-normal text-ink tabular-nums">
            <AnimatedSoles cents={summary.kpis.netProfitCents} />
          </div>
          <div className="text-[11px] text-sub">
            (Salón &amp; Spa + Micropigmentación) − Egresos
          </div>
        </div>
      </div>

      {/* 2. Arqueo por Método de Pago */}
      <div className="bg-card border border-line rounded-2xl p-5 space-y-4 shadow-soft">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink">
            Arqueo por Método de Pago (Citas + POS)
          </h2>
          <span className="text-xs text-sub">
            Operaciones Mixtas: <strong className="text-ink">{summary.paymentBreakdown.mixtoCount}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-paper border border-line space-y-1">
            <div className="flex items-center gap-2 text-xs text-sub">
              <Banknote className="w-4 h-4 text-emerald-600" />
              <span>Efectivo en Caja</span>
            </div>
            <div className="text-lg font-medium text-ink">
              {formatSoles(summary.paymentBreakdown.efectivoCents)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-paper border border-line space-y-1">
            <div className="flex items-center gap-2 text-xs text-sub">
              <Smartphone className="w-4 h-4 text-purple-600" />
              <span>Yape</span>
            </div>
            <div className="text-lg font-medium text-ink">
              {formatSoles(summary.paymentBreakdown.yapeCents)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-paper border border-line space-y-1">
            <div className="flex items-center gap-2 text-xs text-sub">
              <CreditCard className="w-4 h-4 text-sky-600" />
              <span>Tarjeta (Base Neta)</span>
            </div>
            <div className="text-lg font-medium text-ink">
              {formatSoles(summary.paymentBreakdown.tarjetaBaseCents)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-paper border border-plum/30 space-y-1">
            <div className="flex items-center gap-2 text-xs text-plum-soft">
              <CreditCard className="w-4 h-4 text-plum" />
              <span>Recargo Tarjeta</span>
            </div>
            <div className="text-lg font-medium text-plum-soft tabular-nums">
              {formatSoles(summary.paymentBreakdown.tarjetaSurchargeCents)}
            </div>
            <div className="text-[11px] text-mute tabular-nums">
              Total voucher POS: {formatSoles(summary.paymentBreakdown.tarjetaTotalCents)}
            </div>
          </div>
        </div>

        {/* Barra proporcional de mezcla de pagos */}
        {(() => {
          const payTotal =
            summary.paymentBreakdown.efectivoCents +
            summary.paymentBreakdown.yapeCents +
            summary.paymentBreakdown.tarjetaBaseCents;
          const pctCash = payTotal > 0 ? Math.round((summary.paymentBreakdown.efectivoCents / payTotal) * 100) : 0;
          const pctYape = payTotal > 0 ? Math.round((summary.paymentBreakdown.yapeCents / payTotal) * 100) : 0;
          const pctCard = payTotal > 0 ? Math.max(0, 100 - pctCash - pctYape) : 0;
          return (
            <div className="space-y-1.5 pt-1">
              <div className="h-2 w-full rounded-full bg-paper overflow-hidden flex border border-line">
                {payTotal > 0 ? (
                  <>
                    <div
                      className="h-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${pctCash}%` }}
                      title={`Efectivo ${pctCash}%`}
                    />
                    <div
                      className="h-full bg-purple-600 transition-all duration-500"
                      style={{ width: `${pctYape}%` }}
                      title={`Yape ${pctYape}%`}
                    />
                    <div
                      className="h-full bg-sky-500 transition-all duration-500"
                      style={{ width: `${pctCard}%` }}
                      title={`Tarjeta ${pctCard}%`}
                    />
                  </>
                ) : (
                  <div className="h-full w-full bg-line/60" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-sub tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" /> Efectivo {pctCash}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-purple-600" /> Yape {pctYape}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-sky-500" /> Tarjeta {pctCard}%
                </span>
              </div>
            </div>
          );
        })()}
      </div>

      {/* 3. Producción Separada: Salón & Spa vs Micropigmentación */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-card border border-line rounded-2xl p-5 space-y-4 shadow-soft">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <div className="flex items-center gap-2">
              <Scissors className="w-4 h-4 text-plum" />
              <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink">Unidad: Salón &amp; Spa</h2>
            </div>
            <span className="text-sm font-medium text-emerald-600 tabular-nums">
              {formatSoles(summary.kpis.salonSpaIncomeCents)}
            </span>
          </div>

          <div className="space-y-2.5">
            {summary.salonSpaByCategory.map((cat) => {
              const vis = getCategoryVisual(cat.categoryName);
              const pct =
                summary.kpis.salonSpaIncomeCents > 0
                  ? Math.round((cat.collectedCents / summary.kpis.salonSpaIncomeCents) * 100)
                  : 0;
              return (
                <div
                  key={cat.categoryName}
                  className="px-3.5 py-2.5 rounded-xl bg-paper border border-line/80 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${vis.dot}`} />
                      <span className="font-medium text-ink">{cat.categoryName}</span>
                      <span className="text-mute">({cat.servicesCount} srv)</span>
                    </div>
                    <span className="font-medium text-body-strong tabular-nums">
                      {formatSoles(cat.collectedCents)}
                      {pct > 0 && <span className="text-[10px] text-sub ml-1.5">{pct}%</span>}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-card overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${vis.bar}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            <div className="px-3.5 py-2.5 rounded-xl bg-paper border border-line/80 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-plum" />
                  <span className="font-medium text-plum-soft">Ventas Productos (POS)</span>
                  <span className="text-mute">({summary.kpis.posSalesCount} tickets)</span>
                </div>
                <span className="font-medium text-plum-soft tabular-nums">
                  {formatSoles(summary.kpis.posIncomeCents)}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-card overflow-hidden">
                <div
                  className="h-full rounded-full bg-plum transition-all duration-500"
                  style={{
                    width: `${
                      summary.kpis.salonSpaIncomeCents > 0
                        ? Math.round((summary.kpis.posIncomeCents / summary.kpis.salonSpaIncomeCents) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="bg-card border border-plum/30 rounded-2xl p-5 space-y-4 shadow-soft">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-plum" />
              <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink">
                Unidad Exclusiva: Micropigmentación (Dueña)
              </h2>
            </div>
            <span className="text-sm font-medium text-plum-soft tabular-nums">
              {formatSoles(summary.kpis.micropigmentationIncomeCents)}
            </span>
          </div>

          <div className="space-y-2.5">
            {summary.micropigmentationBySubcategory.map((sub) => {
              const pct =
                summary.kpis.micropigmentationIncomeCents > 0
                  ? Math.round((sub.collectedCents / summary.kpis.micropigmentationIncomeCents) * 100)
                  : 0;
              return (
                <div
                  key={sub.subcategoryName}
                  className="px-3.5 py-3 rounded-xl bg-paper border border-line text-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-medium text-ink">{sub.subcategoryName}</div>
                      <div className="text-[11px] text-mute">
                        {sub.servicesCount} procedimientos · Caja separada (0% comisión)
                      </div>
                    </div>
                    <span className="text-sm font-medium text-plum-soft tabular-nums">
                      {formatSoles(sub.collectedCents)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-card overflow-hidden">
                    <div
                      className="h-full rounded-full bg-plum transition-all duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Ranking y Comisiones + 5. Centro de Alertas */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 bg-card border border-line rounded-2xl p-5 space-y-4 shadow-soft">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink flex items-center gap-2">
              <Award className="w-4 h-4 text-plum" />
              Ranking y Comisiones por Especialista
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-sub">
                  <th className="py-2 pr-3">Especialista</th>
                  <th className="py-2 px-2 text-right">Servicios</th>
                  <th className="py-2 px-2 text-right">Ing. Servicios</th>
                  <th className="py-2 px-2 text-right">POS (Un.)</th>
                  <th className="py-2 px-2 text-right">Ing. POS</th>
                  <th className="py-2 pl-2 text-right text-plum-soft">Comisión</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {summary.specialistRanking.map((sp) => (
                  <tr key={sp.specialistId} className="hover:bg-paper/60">
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-ink">{sp.fullName}</div>
                      <div className="text-[11px] text-mute">{sp.specialty}</div>
                    </td>
                    <td className="py-2.5 px-2 text-right text-body">{sp.servicesCount}</td>
                    <td className="py-2.5 px-2 text-right font-medium text-ink">
                      {formatSoles(sp.servicesRevenueCents)}
                    </td>
                    <td className="py-2.5 px-2 text-right text-body">{sp.posUnitsSold}</td>
                    <td className="py-2.5 px-2 text-right font-medium text-ink">
                      {formatSoles(sp.posRevenueCents)}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-medium text-plum-soft">
                      {formatSoles(sp.totalCommissionCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Centro de Alertas */}
        <div className="bg-card border border-line rounded-2xl p-5 space-y-4 shadow-soft">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-plum" />
              Centro de Alertas ({totalAlerts})
            </h2>
          </div>

          {totalAlerts === 0 ? (
            <div className="p-6 text-center rounded-xl bg-paper border border-dashed border-line text-xs text-mute">
              Sin alertas pendientes. Inventario y autorizaciones al día.
            </div>
          ) : (
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {summary.alerts.lowStockProducts.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-xl bg-lilac border border-plum/40 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between font-medium text-plum-soft">
                    <span className="flex items-center gap-1.5">
                      <ShoppingCart className="w-3.5 h-3.5" />
                      Stock Crítico (Lista Compras)
                    </span>
                    <span>
                      {p.stock} / mín {p.min_stock}
                    </span>
                  </div>
                  <div className="text-ink font-medium">{p.name}</div>
                  <Link
                    href="/dashboard/pos"
                    className="inline-block text-[11px] text-plum-soft underline hover:text-plum"
                  >
                    Reabastecer en POS e Inventario →
                  </Link>
                </div>
              ))}

              {summary.alerts.serviceDeletionRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-3 rounded-xl bg-rose-50 border border-rose-500/40 space-y-2 text-xs"
                >
                  <div className="font-medium text-rose-700">
                    Solicitud Extorno Servicio ({req.appointment_code})
                  </div>
                  <div className="text-ink">
                    {req.service_name} · {req.client_name} ({formatSoles(req.service_price_cents)})
                  </div>
                  <div className="text-[11px] text-sub">
                    Motivo: {req.deletion_reason || "Sin detalle"}
                  </div>
                  {userRole === "admin" ? (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleServiceDeletionDecision(req.appointment_id, req.id, true)}
                        className="flex-1 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-card font-medium flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Aprobar Extorno
                      </button>
                      <button
                        type="button"
                        onClick={() => handleServiceDeletionDecision(req.appointment_id, req.id, false)}
                        className="px-2.5 py-1.5 rounded-lg bg-line text-body hover:text-ink cursor-pointer"
                      >
                        Rechazar
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-plum-soft">
                      Esperando aprobación de Dueña (Admin)
                    </div>
                  )}
                </div>
              ))}

              {summary.alerts.expenseDeletionRequests.map((exp) => (
                <div
                  key={exp.id}
                  className="p-3 rounded-xl bg-rose-50 border border-rose-500/40 space-y-2 text-xs"
                >
                  <div className="font-medium text-rose-700">
                    Solicitud Anulación Egreso ({exp.expense_date})
                  </div>
                  <div className="text-ink">
                    {exp.description} — {formatSoles(exp.amount_cents)}
                  </div>
                  <div className="text-[11px] text-sub">
                    Motivo: {exp.deletion_request_reason || "Sin detalle"}
                  </div>
                  {userRole === "admin" ? (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleExpenseVoidDecision(exp.id, true, exp.deletion_request_reason || undefined)
                        }
                        className="flex-1 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-card font-medium flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Anular Egreso
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExpenseVoidDecision(exp.id, false)}
                        className="px-2.5 py-1.5 rounded-lg bg-line text-body hover:text-ink cursor-pointer"
                      >
                        Rechazar
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-plum-soft">
                      Esperando aprobación de Dueña (Admin)
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
