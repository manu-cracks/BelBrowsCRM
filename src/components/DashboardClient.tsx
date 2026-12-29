"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  Banknote,
  BarChart3,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Flame,
  Plus,
  RefreshCw,
  Scissors,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { formatSoles, formatSolesExact } from "@/lib/finance-math";
import { getCategoryVisual } from "@/lib/category-theme";
import { AnimatedSoles } from "@/components/AnimatedSoles";
import { ToastBanner } from "@/components/ToastBanner";
import { isAdminRole, type DashboardSummary, type PeriodType, type UserRole } from "@/lib/types";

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

function DeltaBadge({
  deltaPct,
  label,
  invertColor = false,
}: {
  deltaPct: number | null;
  label: string;
  invertColor?: boolean;
}) {
  if (deltaPct === null) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#f3ece8] text-[#6d5966] border border-[#e3d7d1]">
        Nuevo · {label}
      </span>
    );
  }
  const isUp = deltaPct > 0;
  const isZero = deltaPct === 0;
  const isGood = invertColor ? !isUp : isUp;
  const cls = isZero
    ? "bg-[#f3ece8] text-[#6d5966] border-[#e3d7d1]"
    : isGood
      ? "bg-[#e7f7ed] text-[#15803d] border-[#bce3ca]"
      : "bg-[#feecec] text-[#b91c1c] border-[#f6c4c4]";
  const arrow = isZero ? "•" : isUp ? "▲" : "▼";
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border tabular-nums ${cls}`}>
      <span>{arrow} {isUp ? `+${deltaPct}%` : `${deltaPct}%`}</span>
      <span className="opacity-80">{label}</span>
    </span>
  );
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

  const handleCopyDailyClose = async () => {
    const lines = [
      `✨ *BEL BROWS — CIERRE DE CAJA*`,
      `📅 Periodo: ${summary.dateRange.label}`,
      `────────────────────`,
      `💚 Ingresos Totales: *${formatSoles(summary.kpis.totalIncomeCents)}*`,
      `   • Efectivo en Caja: ${formatSoles(summary.paymentBreakdown.efectivoCents)}`,
      `   • Yape: ${formatSoles(summary.paymentBreakdown.yapeCents)}`,
      `   • Salón & Spa: ${formatSoles(summary.kpis.salonSpaIncomeCents)}`,
      `   • Micropigmentación: ${formatSoles(summary.kpis.micropigmentationIncomeCents)}`,
      `🔴 Egresos Activos (${summary.kpis.expensesCount}): *${formatSoles(summary.kpis.expensesTotalCents)}*`,
      `🏆 Ganancia Neta Real: *${formatSoles(summary.kpis.netProfitCents)}*`,
      `────────────────────`,
      `📋 Citas confirmadas: ${summary.kpis.confirmedAppointmentsCount} / ${summary.kpis.appointmentsCount}`,
      `🧾 Ticket Promedio: ${formatSoles(summary.kpis.avgTicketCents)}`,
      `⏳ Por cobrar en citas: ${formatSoles(summary.kpis.pendingBalanceCents)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setActionMsg("Cierre de caja copiado — listo para pegar en WhatsApp.");
    } catch {
      setActionMsg("No se pudo copiar automáticamente. Verifica permisos del navegador.");
    }
  };

  return (
    <div className="relative space-y-6">
      {/* Rama de olivo colgante anclada en la esquina superior derecha (no sigue el scroll, mantiene brisa suave) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/dash-olive-tr.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none hidden lg:block absolute -top-10 -right-10 z-0 w-36 xl:w-44 h-auto opacity-90 animate-leaf-sway"
      />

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
      {/* Header & Filtros con doble marco champagne */}
      <div className="relative z-10 flex flex-col xl:flex-row xl:items-end justify-between gap-5">
        <div>
          <div className="eyebrow mb-2 text-[#5c4855]">{getLimaGreeting()} · Resumen ejecutivo</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal text-ink tracking-tight">
            Dashboard Consolidado en Tiempo Real
          </h1>
          <p className="text-[13px] text-[#5c4855] mt-2 font-normal">
            Periodo activo: <span className="text-ink font-medium">{summary.dateRange.label}</span> · Zona horaria America/Lima
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="p-[3px] rounded-full bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft backdrop-blur-sm">
            <div className="flex items-center p-0.5 rounded-full border border-[#e3d6c4] bg-[#fffdfb]">
              {(["diario", "quincenal", "mensual"] as PeriodType[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handlePeriodChange(p)}
                  className={`px-4 py-1.5 rounded-full text-xs capitalize tracking-[0.04em] transition cursor-pointer ${
                    period === p
                      ? "bg-plum text-paper font-medium shadow-soft"
                      : "text-body hover:text-plum"
                  }`}
                >
                  {p === "diario" ? "Hoy / Día" : p}
                </button>
              ))}
            </div>
          </div>

          <div className="p-[3px] rounded-full bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft backdrop-blur-sm">
            <input
              type="date"
              value={exactDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="px-3.5 py-1.5 rounded-full bg-[#fffdfb] border border-[#e3d6c4] text-xs text-ink outline-none focus:border-plum"
            />
          </div>

          <div className="p-[3px] rounded-full bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft backdrop-blur-sm">
            <button
              type="button"
              onClick={() => fetchSummary()}
              className="p-2 rounded-full bg-[#fffdfb] border border-[#e3d6c4] text-plum hover:bg-lilac transition cursor-pointer flex items-center justify-center"
              title="Actualizar métricas"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {actionMsg && (
        <ToastBanner
          type="ok"
          text={actionMsg}
          onClose={() => setActionMsg(null)}
        />
      )}

      {/* Barra de Acciones Rápidas (1 clic) + Cierre de Caja para WhatsApp */}
      <div className="relative z-10 flex flex-wrap items-center gap-2.5">
        <Link
          href="/dashboard/agenda"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-plum hover:bg-plum-soft text-paper text-xs font-medium shadow-soft transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nueva Cita</span>
        </Link>
        <Link
          href="/dashboard/pos"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#fffdfb]/95 hover:bg-lilac text-ink border border-[#c9b496] text-xs font-medium shadow-soft transition cursor-pointer"
        >
          <ShoppingBag className="w-3.5 h-3.5 text-plum" />
          <span>Venta POS</span>
        </Link>
        <Link
          href="/dashboard/caja"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#fffdfb]/95 hover:bg-[#feecec] text-[#b91c1c] border border-[#e5baba] text-xs font-medium shadow-soft transition cursor-pointer"
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>Registrar Egreso</span>
        </Link>
        <button
          type="button"
          onClick={handleCopyDailyClose}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#f4fcf6] hover:bg-[#e5f6eb] text-[#15803d] border border-[#a9d7ba] text-xs font-medium shadow-soft transition cursor-pointer ml-auto"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Copiar Cierre para WhatsApp</span>
        </button>
      </div>

      {/* 1. KPIs Financieros del Día con doble marco champagne, semáforo visual y medallón botánico */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Citas del Periodo (celeste sereno + ámbar si hay saldo por cobrar) */}
        <div
          className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.24)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-float animate-fade-up"
          style={{ animationDelay: "0ms" }}
        >
          <div className="relative h-full overflow-hidden rounded-[16px] border border-[#cddbeb] bg-gradient-to-br from-[#f9fbfe] via-[#f5f9fd] to-[#edf4fb] p-4 space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/dash-kpi-1.png"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute top-0 right-0 w-[96px] h-auto mix-blend-multiply"
            />
            <div className="relative z-10 pr-20 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#355c82]">
              Citas del Periodo
            </div>
            <div className="relative z-10 font-display text-3xl font-normal text-ink tabular-nums">
              {summary.kpis.confirmedAppointmentsCount}
              <span className="text-xs font-normal text-sub ml-2">
                confirmadas / {summary.kpis.appointmentsCount} totales
              </span>
            </div>
            <div className="relative z-10 text-[11px] text-[#5c4855] tabular-nums">
              Por cobrar en citas:{" "}
              <span
                className={
                  summary.kpis.pendingBalanceCents > 0
                    ? "text-[#b45309] font-semibold"
                    : "text-ink font-medium"
                }
              >
                {formatSoles(summary.kpis.pendingBalanceCents)}
              </span>
            </div>
            <div className="relative z-10 pt-0.5">
              <DeltaBadge
                deltaPct={summary.comparison.appointmentsDeltaPct}
                label={summary.comparison.prevLabel}
              />
            </div>
          </div>
        </div>

        {/* KPI 2: Ingresos Totales (tinte verde ingreso) */}
        <div
          className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.24)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-float animate-fade-up"
          style={{ animationDelay: "50ms" }}
        >
          <div className="relative h-full overflow-hidden rounded-[16px] border border-[#bfe3cc] bg-gradient-to-br from-[#f6fcf8] via-[#f0faf3] to-[#e6f6ec] p-4 space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/dash-kpi-2.png"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute top-0 right-0 w-[86px] h-auto mix-blend-multiply"
            />
            <div className="relative z-10 pr-20 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#15803d]">
              Ingresos Totales (Neto)
            </div>
            <div className="relative z-10 font-display text-3xl font-normal text-[#15803d] tabular-nums">
              <AnimatedSoles cents={summary.kpis.totalIncomeCents} />
            </div>
            <div className="relative z-10 text-[11px] text-[#3f5d4a] tabular-nums">
              Ticket prom: <strong className="text-[#14532d]">{formatSoles(summary.kpis.avgTicketCents)}</strong> · Salón {formatSoles(summary.kpis.salonSpaIncomeCents)}
            </div>
            <div className="relative z-10 pt-0.5">
              <DeltaBadge
                deltaPct={summary.comparison.incomeDeltaPct}
                label={summary.comparison.prevLabel}
              />
            </div>
          </div>
        </div>

        {/* KPI 3: Egresos Activos (tinte rojo sutil + texto rojo intenso) */}
        <div
          className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#e0a6a6] shadow-[0_12px_30px_-18px_rgba(185,28,28,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-float animate-fade-up"
          style={{ animationDelay: "100ms" }}
        >
          <div className="relative h-full overflow-hidden rounded-[16px] border border-[#f5b8b8] bg-gradient-to-br from-[#fff6f6] via-[#ffeded] to-[#fee2e2] p-4 space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/dash-kpi-3.png"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute top-0 right-0 w-[100px] h-auto mix-blend-multiply"
            />
            <div className="relative z-10 pr-20 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#b91c1c]">
              Egresos Activos
            </div>
            <div className="relative z-10 font-display text-3xl font-medium text-[#dc2626] tabular-nums">
              <AnimatedSoles cents={summary.kpis.expensesTotalCents} />
            </div>
            <div className="relative z-10 text-[11px] text-[#8f2d2d] tabular-nums">
              {summary.kpis.expensesCount} gastos registrados (excluye anulados)
            </div>
            <div className="relative z-10 pt-0.5">
              <DeltaBadge
                deltaPct={summary.comparison.expensesDeltaPct}
                label={summary.comparison.prevLabel}
                invertColor
              />
            </div>
          </div>
        </div>

        {/* KPI 4: Ganancia Neta Real (champagne cálido si >= 0, rojo alerta si < 0) */}
        <div
          className={`p-[4px] rounded-[20px] bg-[#fffdfb]/92 backdrop-blur-[6px] border shadow-[0_12px_30px_-18px_rgba(75,46,82,0.24)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-float animate-fade-up ${
            summary.kpis.netProfitCents < 0 ? "border-[#e0a6a6]" : "border-[#c9b496]"
          }`}
          style={{ animationDelay: "150ms" }}
        >
          <div
            className={`relative h-full overflow-hidden rounded-[16px] border p-4 space-y-2 ${
              summary.kpis.netProfitCents < 0
                ? "border-[#f5b8b8] bg-gradient-to-br from-[#fff6f6] via-[#ffeded] to-[#fee2e2]"
                : "border-[#ddd0bc] bg-gradient-to-br from-[#fffdfb] via-[#fcf8f5] to-[#f6efe7]"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/dash-kpi-4.png"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute top-0 right-0 w-[102px] h-auto mix-blend-multiply"
            />
            <div
              className={`relative z-10 pr-20 text-[10px] font-semibold uppercase tracking-[0.18em] ${
                summary.kpis.netProfitCents < 0 ? "text-[#b91c1c]" : "text-plum"
              }`}
            >
              Ganancia Neta Real
            </div>
            <div
              className={`relative z-10 font-display text-3xl font-normal tabular-nums ${
                summary.kpis.netProfitCents < 0 ? "text-[#dc2626] font-medium" : "text-ink"
              }`}
            >
              <AnimatedSoles cents={summary.kpis.netProfitCents} />
            </div>
            <div className="relative z-10 text-[11px] text-[#5c4855]">
              (Salón &amp; Spa + Micropigmentación) − Egresos
            </div>
            <div className="relative z-10 pt-0.5">
              <DeltaBadge
                deltaPct={summary.comparison.profitDeltaPct}
                label={summary.comparison.prevLabel}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 2. Arqueo por Método de Pago con referencias visuales: Efectivo (Verde) y Yape (Morado) */}
      <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_32px_-18px_rgba(75,46,82,0.24)]">
        <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink">
              Arqueo por Método de Pago (Citas + POS)
            </h2>
            <span className="text-xs text-[#5c4855]">
              Operaciones Mixtas: <strong className="text-ink">{summary.paymentBreakdown.mixtoCount}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {/* Efectivo en Caja — Verde billete */}
            <div className="p-[3px] rounded-2xl border border-[#a9d7ba] bg-[#f4fcf6]">
              <div className="relative overflow-hidden rounded-[13px] border border-[#c6e8d2] bg-gradient-to-br from-[#f4fcf6] via-[#ecf9f0] to-[#e1f5e8] p-3.5 space-y-1.5 min-h-[86px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/dash-card-sprig.png"
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 right-0 w-16 h-auto mix-blend-multiply opacity-75"
                />
                <div className="relative z-10 flex items-center gap-2 text-xs font-semibold text-[#15803d]">
                  <Banknote className="w-4 h-4 text-[#15803d]" />
                  <span>Efectivo en Caja</span>
                </div>
                <div className="relative z-10 text-2xl font-semibold text-[#14532d] tabular-nums">
                  {formatSoles(summary.paymentBreakdown.efectivoCents)}
                </div>
              </div>
            </div>

            {/* Yape — Morado Yape */}
            <div className="p-[3px] rounded-2xl border border-[#cfaee6] bg-[#faf5fd]">
              <div className="relative overflow-hidden rounded-[13px] border border-[#dfc5f0] bg-gradient-to-br from-[#faf5fd] via-[#f4e9fb] to-[#ecddf7] p-3.5 space-y-1.5 min-h-[86px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/dash-card-sprig.png"
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 right-0 w-16 h-auto mix-blend-multiply opacity-75"
                />
                <div className="relative z-10 flex items-center gap-2 text-xs font-semibold text-[#742284]">
                  <Smartphone className="w-4 h-4 text-[#742284]" />
                  <span>Yape</span>
                </div>
                <div className="relative z-10 text-2xl font-semibold text-[#5b1a68] tabular-nums">
                  {formatSoles(summary.paymentBreakdown.yapeCents)}
                </div>
              </div>
            </div>

            {/* Tarjeta (+3%) — Azul POS */}
            <div className="p-[3px] rounded-2xl border border-[#93c5fd] bg-[#f0f9ff]">
              <div className="relative overflow-hidden rounded-[13px] border border-[#bae6fd] bg-gradient-to-br from-[#f0f9ff] via-[#e0f2fe] to-[#d6eeff] p-3.5 space-y-1.5 min-h-[86px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/dash-card-sprig.png"
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 right-0 w-16 h-auto mix-blend-multiply opacity-75"
                />
                <div className="relative z-10 flex items-center gap-2 text-xs font-semibold text-[#0369a1]">
                  <Wallet className="w-4 h-4 text-[#0369a1]" />
                  <span>Tarjeta (+3%)</span>
                </div>
                <div className="relative z-10 text-2xl font-semibold text-[#075985] tabular-nums">
                  {formatSolesExact(summary.paymentBreakdown.tarjetaTotalCents)}
                </div>
                {summary.paymentBreakdown.tarjetaSurchargeCents > 0 && (
                  <div className="relative z-10 text-[10px] text-[#0369a1] tabular-nums">
                    Base {formatSoles(summary.paymentBreakdown.tarjetaBaseCents)} + Recargo{" "}
                    {formatSolesExact(summary.paymentBreakdown.tarjetaSurchargeCents)}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Barra proporcional de mezcla de pagos (Efectivo Verde vs Yape Morado) */}
          {(() => {
            const payTotal =
              summary.paymentBreakdown.efectivoCents +
              summary.paymentBreakdown.yapeCents;
            const pctCash = payTotal > 0 ? Math.round((summary.paymentBreakdown.efectivoCents / payTotal) * 100) : 0;
            const pctYape = payTotal > 0 ? Math.max(0, 100 - pctCash) : 0;
            return (
              <div className="space-y-1.5 pt-1">
                <div className="h-2.5 w-full rounded-full bg-[#efe8e3] overflow-hidden flex border border-[#e2d7cd]">
                  {payTotal > 0 ? (
                    <>
                      <div
                        className="h-full bg-[#16a34a] transition-all duration-500"
                        style={{ width: `${pctCash}%` }}
                        title={`Efectivo ${pctCash}%`}
                      />
                      <div
                        className="h-full bg-[#742284] transition-all duration-500"
                        style={{ width: `${pctYape}%` }}
                        title={`Yape ${pctYape}%`}
                      />
                    </>
                  ) : (
                    <div className="h-full w-full bg-[#e4d9d5]/70" />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-[#15803d]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#16a34a]" /> Efectivo {pctCash}%
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#742284]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#742284]" /> Yape {pctYape}%
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* 2B. Gráfico de Tendencia Diaria (Ingresos vs Egresos) */}
      {summary.dailyTrend.length > 0 && (() => {
        const maxVal = Math.max(
          100,
          ...summary.dailyTrend.map((d) => Math.max(d.incomeCents, d.expensesCents))
        );
        return (
          <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.22)]">
            <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-plum" />
                  Tendencia Diaria: Ingresos vs Egresos ({period === "diario" ? "Últimos 7 días" : summary.dateRange.label})
                </h2>
                <div className="flex items-center gap-4 text-[11px] font-medium">
                  <span className="inline-flex items-center gap-1.5 text-[#15803d]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#16a34a]" /> Ingresos
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#b91c1c]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#dc2626]" /> Egresos
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto pb-1">
                <div className="flex items-end gap-2 min-w-[360px] h-40 pt-4 px-1">
                  {summary.dailyTrend.map((day) => {
                    const incPct = day.incomeCents > 0 ? Math.max(6, Math.round((day.incomeCents / maxVal) * 100)) : 0;
                    const expPct = day.expensesCents > 0 ? Math.max(6, Math.round((day.expensesCents / maxVal) * 100)) : 0;
                    return (
                      <div
                        key={day.date}
                        title={`${day.label} · Ingresos: ${formatSoles(day.incomeCents)} · Egresos: ${formatSoles(day.expensesCents)} · Neto: ${formatSoles(day.netCents)}`}
                        className="group flex-1 min-w-[26px] h-full flex flex-col items-center justify-end gap-1.5"
                      >
                        <div className="w-full flex-1 flex items-end justify-center gap-1 border-b border-[#ece3d9] pb-1">
                          <div
                            className="w-2.5 sm:w-3.5 rounded-t-md bg-[#16a34a]/85 group-hover:bg-[#15803d] transition-all duration-300"
                            style={{ height: `${incPct}%` }}
                          />
                          {expPct > 0 && (
                            <div
                              className="w-2 sm:w-3 rounded-t-md bg-[#dc2626]/85 group-hover:bg-[#b91c1c] transition-all duration-300"
                              style={{ height: `${expPct}%` }}
                            />
                          )}
                        </div>
                        <span className="text-[10px] text-[#6d5966] tabular-nums whitespace-nowrap">
                          {day.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 2C. Operación en Vivo de Hoy: Próximas Citas + Estado del Equipo (QR) + Top Servicios */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Próximas Citas de Hoy */}
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.22)]">
          <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-3.5 flex flex-col">
            <div className="flex items-center justify-between border-b border-[#e5dac9] pb-2.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-plum" />
                Agenda de Hoy ({summary.upcomingAppointments.length})
              </h2>
              <Link href="/dashboard/agenda" className="text-[11px] text-plum hover:underline font-medium">
                Ver todas →
              </Link>
            </div>

            {summary.upcomingAppointments.length === 0 ? (
              <div className="flex-1 flex items-center justify-center p-5 rounded-xl bg-[#faf6f2] border border-dashed border-[#d9cbb7] text-xs text-sub text-center">
                Sin citas programadas para hoy.
              </div>
            ) : (
              <div className="space-y-2">
                {summary.upcomingAppointments.map((ap) => (
                  <div
                    key={ap.id}
                    className="p-2.5 rounded-xl bg-[#faf6f2] border border-[#e5dac9] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-plum tabular-nums">
                        {ap.startTime}–{ap.endTime}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                          ap.balanceCents === 0
                            ? "bg-[#e7f7ed] text-[#15803d]"
                            : "bg-[#fef3c7] text-[#b45309]"
                        }`}
                      >
                        {ap.balanceCents === 0 ? "Pagada" : `Falta ${formatSoles(ap.balanceCents)}`}
                      </span>
                    </div>
                    <div className="font-medium text-ink truncate">{ap.clientName}</div>
                    <div className="text-[11px] text-sub truncate">
                      {ap.servicesSummary} · {ap.specialistNames}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Estado del Equipo Hoy (Asistencia QR) */}
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.22)]">
          <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-3.5 flex flex-col">
            <div className="flex items-center justify-between border-b border-[#e5dac9] pb-2.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink flex items-center gap-2">
                <Users className="w-4 h-4 text-plum" />
                Equipo Hoy (QR)
              </h2>
              <Link href="/dashboard/asistencia" className="text-[11px] text-plum hover:underline font-medium">
                Asistencia →
              </Link>
            </div>

            <div className="space-y-2">
              {summary.teamToday.map((member) => {
                const badgeMap: Record<string, { label: string; cls: string }> = {
                  presente: { label: "Presente", cls: "bg-[#e7f7ed] text-[#15803d] border-[#bce3ca]" },
                  tardanza: { label: `Tardanza ${member.tardyMinutes}m`, cls: "bg-[#fef3c7] text-[#b45309] border-[#f5d88a]" },
                  en_permiso: { label: "En pausa", cls: "bg-[#e9f2fb] text-[#2563eb] border-[#bfd7f5]" },
                  salida_emergencia: { label: "Emergencia", cls: "bg-[#feecec] text-[#b91c1c] border-[#f6c4c4]" },
                  sin_marcar: { label: "Sin marcar", cls: "bg-[#f3ece8] text-[#6d5966] border-[#e3d7d1]" },
                };
                const st = badgeMap[member.status] ?? badgeMap.sin_marcar;
                return (
                  <div
                    key={member.specialistId}
                    className="px-3 py-2.5 rounded-xl bg-[#faf6f2] border border-[#e5dac9] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink truncate">{member.fullName}</div>
                      <div className="text-[10px] text-sub flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3" />
                        {member.checkIn
                          ? `${member.checkIn}${member.checkOut ? ` → ${member.checkOut}` : " (en turno)"}`
                          : "Pendiente de ingreso"}
                      </div>
                    </div>
                    <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium border ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Top 5 Servicios Más Pedidos */}
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.22)]">
          <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-3.5 flex flex-col">
            <div className="flex items-center justify-between border-b border-[#e5dac9] pb-2.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#b45309]" />
                Top Servicios del Periodo
              </h2>
            </div>

            {summary.topServices.length === 0 ? (
              <div className="flex-1 flex items-center justify-center p-5 rounded-xl bg-[#faf6f2] border border-dashed border-[#d9cbb7] text-xs text-sub text-center">
                Aún no hay servicios registrados en este periodo.
              </div>
            ) : (
              <div className="space-y-2">
                {summary.topServices.map((srv, idx) => (
                  <div
                    key={`${srv.serviceName}-${idx}`}
                    className="px-3 py-2.5 rounded-xl bg-[#faf6f2] border border-[#e5dac9] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-lilac text-plum text-[10px] font-semibold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">{srv.serviceName}</div>
                        <div className="text-[10px] text-sub truncate">
                          {srv.categoryName} · {srv.count} {srv.count === 1 ? "vez" : "veces"}
                        </div>
                      </div>
                    </div>
                    <span className="font-semibold text-[#15803d] tabular-nums shrink-0">
                      {formatSoles(srv.revenueCents)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Producción Separada: Salón & Spa vs Micropigmentación */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.22)]">
          <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#e5dac9] pb-3">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4 text-plum" />
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink">
                  Unidad: Salón &amp; Spa
                </h2>
              </div>
              <span className="text-sm font-medium text-ink tabular-nums">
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
                    className="px-3.5 py-2.5 rounded-xl bg-[#faf6f2] border border-[#e3d8ca] text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${vis.dot}`} />
                        <span className="font-medium text-ink">{cat.categoryName}</span>
                        <span className="text-sub">({cat.servicesCount} srv)</span>
                      </div>
                      <span className="font-medium text-body-strong tabular-nums">
                        {formatSoles(cat.collectedCents)}
                        {pct > 0 && <span className="text-[10px] text-sub ml-1.5">{pct}%</span>}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#ebe3dc] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${vis.bar}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="px-3.5 py-2.5 rounded-xl bg-[#faf6f2] border border-[#e3d8ca] text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-plum" />
                    <span className="font-medium text-plum-soft">Ventas Productos (POS)</span>
                    <span className="text-sub">({summary.kpis.posSalesCount} tickets)</span>
                  </div>
                  <span className="font-medium text-plum-soft tabular-nums">
                    {formatSoles(summary.kpis.posIncomeCents)}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#ebe3dc] overflow-hidden">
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
        </div>

        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.22)]">
          <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#e5dac9] pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-plum" />
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink">
                  Unidad Exclusiva: Micropigmentación (Dueña)
                </h2>
              </div>
              <span className="text-sm font-medium text-ink tabular-nums">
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
                    className="p-[3px] rounded-2xl border border-[#d9cbb7] bg-[#fffdfb]"
                  >
                    <div className="px-3.5 py-3 rounded-[13px] bg-[#faf6f2] border border-[#e7ddd0] text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-ink">{sub.subcategoryName}</div>
                          <div className="text-[11px] text-sub">
                            {sub.servicesCount} procedimientos · Caja separada (0% comisión)
                          </div>
                        </div>
                        <span className="text-sm font-medium text-ink tabular-nums">
                          {formatSoles(sub.collectedCents)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#ebe3dc] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-plum transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Ranking y Comisiones + 5. Centro de Alertas */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.22)]">
          <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                <Award className="w-4 h-4 text-plum" />
                Ranking y Comisiones por Especialista
              </h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e5dac9] text-sub">
                    <th className="py-2 pr-3">Especialista</th>
                    <th className="py-2 px-2 text-right">Servicios</th>
                    <th className="py-2 px-2 text-right">Ing. Servicios</th>
                    <th className="py-2 px-2 text-right">POS (Un.)</th>
                    <th className="py-2 px-2 text-right">Ing. POS</th>
                    <th className="py-2 pl-2 text-right text-plum-soft">Comisión</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ece3d9]">
                  {summary.specialistRanking.map((sp) => (
                    <tr key={sp.specialistId} className="hover:bg-[#faf6f2]/80">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-ink">{sp.fullName}</div>
                        <div className="text-[11px] text-sub">{sp.specialty}</div>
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
        </div>

        {/* Centro de Alertas */}
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-[0_12px_30px_-18px_rgba(75,46,82,0.22)]">
          <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-plum" />
                Centro de Alertas ({totalAlerts})
              </h2>
            </div>

            {totalAlerts === 0 ? (
              <div className="p-6 text-center rounded-xl bg-[#faf6f2] border border-dashed border-[#d9cbb7] text-xs text-sub">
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
                    {isAdminRole(userRole) ? (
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
                    {isAdminRole(userRole) ? (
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
    </div>
  );
}
