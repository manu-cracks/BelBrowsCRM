"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  Phone,
  Search,
  Sparkles,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { formatSoles } from "@/lib/finance-math";
import type { ClientHistoryItem, ClientSummaryRow } from "@/app/api/clients/route";

interface ClientsSummary {
  total_clients: number;
  returning_clients: number;
  total_visits: number;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  completada: {
    label: "Atendida",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  en_atencion: {
    label: "En atención",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
  },
  programada: {
    label: "Programada",
    cls: "bg-lilac text-plum border-line-strong",
  },
  cancelada: {
    label: "Cancelada",
    cls: "bg-rose-50 text-rose-700 border-rose-200",
  },
};

export function ClientHistoryTab() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ClientsSummary>({
    total_clients: 0,
    returning_clients: 0,
    total_visits: 0,
  });
  const [clients, setClients] = useState<ClientSummaryRow[]>([]);

  // Detalle de clienta seleccionada
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailClient, setDetailClient] = useState<ClientSummaryRow | null>(null);
  const [detailHistory, setDetailHistory] = useState<ClientHistoryItem[]>([]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadClients = useCallback(async (q: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = q ? `?search=${encodeURIComponent(q)}` : "";
      const res = await fetch(`/api/clients${qs}`, { cache: "no-store" });
      const data = (await res.json()) as {
        summary?: ClientsSummary;
        clients?: ClientSummaryRow[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "No se pudo cargar el historial de clientes.");
        return;
      }
      if (data.summary) setSummary(data.summary);
      setClients(data.clients || []);
    } catch {
      setError("Error de conexión al consultar clientes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadClients(debouncedSearch);
  }, [debouncedSearch, loadClients]);

  const openClientDetail = async (phone: string) => {
    setSelectedPhone(phone);
    setDetailLoading(true);
    setDetailClient(null);
    setDetailHistory([]);
    try {
      const res = await fetch(`/api/clients?phone=${encodeURIComponent(phone)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        client?: ClientSummaryRow | null;
        history?: ClientHistoryItem[];
      };
      if (res.ok) {
        setDetailClient(data.client || null);
        setDetailHistory(data.history || []);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 3 KPIs básicos */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-card border border-line p-4 shadow-soft flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-mute">
              Clientas registradas
            </div>
            <div className="font-display text-2xl text-ink mt-1 tabular-nums">
              {summary.total_clients}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-lilac/70 border border-line flex items-center justify-center text-plum">
            <Users className="w-4 h-4" />
          </div>
        </div>

        <div className="rounded-2xl bg-card border border-line p-4 shadow-soft flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-mute">
              Clientas recurrentes
            </div>
            <div className="font-display text-2xl text-plum mt-1 tabular-nums">
              {summary.returning_clients}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-lilac/70 border border-line flex items-center justify-center text-plum">
            <Sparkles className="w-4 h-4" />
          </div>
        </div>

        <div className="rounded-2xl bg-card border border-line p-4 shadow-soft flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-mute">
              Visitas acumuladas
            </div>
            <div className="font-display text-2xl text-ink mt-1 tabular-nums">
              {summary.total_visits}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-lilac/70 border border-line flex items-center justify-center text-plum">
            <History className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Buscador */}
      <div className="rounded-2xl bg-card border border-line p-4 shadow-soft space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl text-ink font-normal">
              Directorio e Historial Básico
            </h2>
            <p className="text-xs text-sub">
              Solo lectura · Agrupado automáticamente por número de celular desde tus citas
            </p>
          </div>
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-mute absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre o celular..."
              className="w-full pl-9 pr-8 py-2 rounded-xl bg-paper border border-line focus:border-plum outline-none text-xs text-ink"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-mute hover:text-plum cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-sub">
            <Loader2 className="w-4 h-4 animate-spin text-plum" />
            <span>Cargando historial de clientes…</span>
          </div>
        ) : clients.length === 0 ? (
          <div className="py-12 text-center space-y-1">
            <p className="text-sm text-ink font-medium">Sin clientas encontradas</p>
            <p className="text-xs text-sub">
              {debouncedSearch
                ? "Prueba con otro nombre o número de celular."
                : "Cuando registres citas en la agenda, las clientas aparecerán aquí automáticamente."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line border border-line rounded-xl overflow-hidden bg-paper/50">
            {clients.map((c) => (
              <div
                key={c.phone}
                className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-lilac/25 transition"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink truncate">
                      {c.client_name}
                    </span>
                    {c.total_visits >= 2 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-lilac text-plum border border-line-strong">
                        Recurrente
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sub">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Phone className="w-3 h-3 text-mute" />
                      {c.phone}
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar className="w-3 h-3 text-mute" />
                      Última visita: {c.last_visit_date}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-5">
                  <div className="flex items-center gap-4 text-right">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-mute">
                        Visitas
                      </div>
                      <div className="text-xs font-semibold text-ink tabular-nums">
                        {c.total_visits}
                        {c.cancelled_visits > 0 && (
                          <span className="text-[10px] font-normal text-rose-600 ml-1">
                            ({c.cancelled_visits} canc.)
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-mute">
                        Invertido
                      </div>
                      <div className="text-xs font-semibold text-plum tabular-nums">
                        {formatSoles(c.total_spent_cents)}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openClientDetail(c.phone)}
                    className="px-3.5 py-2 rounded-xl bg-card hover:bg-lilac border border-line-strong text-xs font-medium text-plum transition cursor-pointer"
                  >
                    Ver historial
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal de detalle cronológico (solo lectura) */}
      {selectedPhone && (
        <div
          className="fixed inset-0 lg:left-[292px] z-[60] bg-ink/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setSelectedPhone(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-3xl bg-paper border border-line-strong shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-line bg-card flex items-start justify-between gap-3">
              <div>
                <div className="eyebrow mb-1">Historial de clienta</div>
                <h3 className="font-display text-2xl text-ink font-normal">
                  {detailClient?.client_name || "Cargando…"}
                </h3>
                <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-sub tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-plum" />
                    {selectedPhone}
                  </span>
                  {detailClient && (
                    <>
                      <span>· {detailClient.total_visits} visitas</span>
                      <span className="font-medium text-plum">
                        · {formatSoles(detailClient.total_spent_cents)} acumulados
                      </span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPhone(null)}
                aria-label="Cerrar historial"
                className="p-2 rounded-xl hover:bg-lilac text-sub hover:text-plum cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto no-scrollbar space-y-3">
              {detailLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-sub">
                  <Loader2 className="w-4 h-4 animate-spin text-plum" />
                  <span>Cargando citas de la clienta…</span>
                </div>
              ) : detailHistory.length === 0 ? (
                <p className="text-xs text-sub text-center py-8">
                  No se encontraron citas registradas para este número.
                </p>
              ) : (
                detailHistory.map((item) => {
                  const badge = STATUS_BADGE[item.status] || {
                    label: item.status,
                    cls: "bg-card text-sub border-line",
                  };
                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-card border border-line p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-ink tabular-nums inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-plum" />
                            {item.appointment_date}
                          </span>
                          <span className="text-sub tabular-nums inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-mute" />
                            {item.start_time}–{item.end_time}
                          </span>
                          <span className="text-[11px] text-mute tabular-nums">
                            {item.appointment_code}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${badge.cls}`}
                          >
                            {item.status === "completada" ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : item.status === "cancelada" ? (
                              <XCircle className="w-3 h-3" />
                            ) : null}
                            {badge.label}
                          </span>
                          <span className="text-xs font-semibold text-plum tabular-nums">
                            {formatSoles(item.total_price_cents)}
                          </span>
                        </div>
                      </div>

                      {item.services.length > 0 && (
                        <div className="space-y-1 pt-1 border-t border-line/70">
                          {item.services.map((srv) => (
                            <div
                              key={srv.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <span className="text-ink">
                                • {srv.service_name}
                                {srv.specialist_name && (
                                  <span className="text-sub">
                                    {" "}
                                    — {srv.specialist_name}
                                  </span>
                                )}
                              </span>
                              <span className="text-sub tabular-nums">
                                {formatSoles(srv.service_price_cents)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {item.notes && (
                        <p className="text-[11px] text-sub italic pt-1 border-t border-line/60">
                          Nota: {item.notes}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
