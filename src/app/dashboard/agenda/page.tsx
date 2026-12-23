"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  MessageCircle,
  Plus,
  Printer,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { ToastBanner } from "@/components/ToastBanner";
import { computeHalfHourAvailability } from "@/lib/availability";
import { calculateCardSurchargeCents, formatSoles, solesToCents } from "@/lib/finance-math";
import { getLimaNow } from "@/lib/lima-time";
import { ThermalTicketModal, type TicketPayload } from "@/components/ThermalTicketModal";
import type {
  AppointmentModality,
  AppointmentRow,
  AttendanceSettings,
  PaymentMethod,
  SalonConfig,
  ServiceRecord,
  SpecialistBlock,
  SpecialistRecord,
  SpecialistSkill,
  UserRole,
} from "@/lib/types";

export default function AgendaPage() {
  const [selectedDate, setSelectedDate] = useState(() => getLimaNow().dateStr);
  const [userRole, setUserRole] = useState<UserRole>("recepcionista");
  const [salonConfig, setSalonConfig] = useState<SalonConfig | null>(null);
  const [attSettings, setAttSettings] = useState<AttendanceSettings | null>(null);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [skills, setSkills] = useState<SpecialistSkill[]>([]);
  const [blocks, setBlocks] = useState<SpecialistBlock[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Modal Nueva Cita
  const [showNewModal, setShowNewModal] = useState(false);
  const [modality, setModality] = useState<AppointmentModality>("cita_whatsapp");
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [assignmentMode, setAssignmentMode] = useState<"unico" | "multi">("multi");
  const [singleSpecialistId, setSingleSpecialistId] = useState("");
  const [draftItems, setDraftItems] = useState<Array<{ serviceId: string; specialistId: string }>>([]);
  const [selectedSlotTime, setSelectedSlotTime] = useState("");
  const [initialPaySoles, setInitialPaySoles] = useState("10");
  const [initialMethod, setInitialMethod] = useState<PaymentMethod>("yape");
  const [mixCash, setMixCash] = useState("0");
  const [mixYape, setMixYape] = useState("0");
  const [mixCard, setMixCard] = useState("0");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Modal Cobro de Saldo
  const [payingAppt, setPayingAppt] = useState<AppointmentRow | null>(null);
  const [payAmountSoles, setPayAmountSoles] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("efectivo");
  const [payMixCash, setPayMixCash] = useState("0");
  const [payMixYape, setPayMixYape] = useState("0");
  const [payMixCard, setPayMixCard] = useState("0");

  // Modal Solicitud Eliminación / Extorno
  const [delTarget, setDelTarget] = useState<{
    appointmentId: string;
    serviceItemId: string;
    serviceName: string;
  } | null>(null);
  const [delReason, setDelReason] = useState("");

  // Modal Ticket Térmico
  const [ticketModal, setTicketModal] = useState<TicketPayload | null>(null);

  const loadAll = useCallback(async (date: string) => {
    setLoading(true);
    try {
      const [meRes, catRes, apptRes] = await Promise.all([
        fetch("/api/auth/me", { cache: "no-store" }),
        fetch("/api/catalogs", { cache: "no-store" }),
        fetch(`/api/appointments?date=${date}`, { cache: "no-store" }),
      ]);
      if (meRes.ok) {
        const me = (await meRes.json()) as { user: { role: UserRole } };
        setUserRole(me.user.role);
      }
      if (catRes.ok) {
        const cat = (await catRes.json()) as any;
        setSalonConfig(cat.salonConfig);
        setAttSettings(cat.attendanceSettings);
        setServices(cat.services || []);
        setSpecialists(cat.specialists || []);
        setSkills(cat.skills || []);
        setBlocks(cat.blocks || []);
        if (cat.salonConfig) {
          setInitialPaySoles(((cat.salonConfig.reference_advance_cents || 1000) / 100).toFixed(0));
        }
      }
      if (apptRes.ok) {
        const ap = (await apptRes.json()) as { appointments: AppointmentRow[] };
        setAppointments(ap.appointments || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll(selectedDate);
  }, [selectedDate, loadAll]);

  const selectedServiceObjects = useMemo(() => {
    const map = new Map(services.map((s) => [s.id, s]));
    return draftItems
      .map((d) => map.get(d.serviceId))
      .filter((s): s is ServiceRecord => Boolean(s));
  }, [draftItems, services]);

  const availableSlots = useMemo(() => {
    if (!attSettings) return [];
    return computeHalfHourAvailability({
      dateStr: selectedDate,
      selectedServices: selectedServiceObjects,
      specialists,
      skills,
      blocks,
      appointments,
      attendanceSettings: attSettings,
      forcedSpecialistId: assignmentMode === "unico" && singleSpecialistId ? singleSpecialistId : undefined,
    });
  }, [
    attSettings,
    selectedDate,
    selectedServiceObjects,
    specialists,
    skills,
    blocks,
    appointments,
    assignmentMode,
    singleSpecialistId,
  ]);

  const draftTotalCents = useMemo(
    () => selectedServiceObjects.reduce((acc, s) => acc + s.price_cents, 0),
    [selectedServiceObjects]
  );

  const surchargePct = salonConfig?.card_surcharge_pct ?? 3.0;
  const initPayCents = solesToCents(initialPaySoles);
  const initCardBase =
    initialMethod === "tarjeta"
      ? initPayCents
      : initialMethod === "mixto"
        ? solesToCents(mixCard)
        : 0;
  const initSurchargeCents = calculateCardSurchargeCents(initCardBase, surchargePct);

  const handleAddDraftService = (serviceId: string) => {
    const srv = services.find((s) => s.id === serviceId);
    if (!srv) return;
    const defaultSpec =
      srv.business_unit === "micropigmentacion"
        ? specialists.find((sp) => sp.specialty.toLowerCase().includes("micropig"))?.id ||
          specialists[0]?.id ||
          ""
        : specialists.find((sp) => !sp.specialty.toLowerCase().includes("micropig"))?.id ||
          specialists[0]?.id ||
          "";
    setDraftItems((prev) => [
      ...prev,
      {
        serviceId,
        specialistId: assignmentMode === "unico" && singleSpecialistId ? singleSpecialistId : defaultSpec,
      },
    ]);
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedSlotTime) {
      setFeedback({ type: "err", text: "Selecciona un bloque horario de 30 min disponible." });
      return;
    }
    if (draftItems.length === 0) {
      setFeedback({ type: "err", text: "Agrega al menos un servicio." });
      return;
    }
    setSubmitting(true);
    try {
      const servicesPayload = draftItems.map((d) => ({
        serviceId: d.serviceId,
        specialistId: assignmentMode === "unico" ? singleSpecialistId || d.specialistId : d.specialistId,
      }));
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          modality,
          clientName,
          clientPhone,
          appointmentDate: selectedDate,
          startTime: selectedSlotTime,
          notes,
          services: servicesPayload,
          initialPayment:
            initPayCents > 0
              ? {
                  amountCents: initPayCents,
                  method: initialMethod,
                  cashCents: solesToCents(mixCash),
                  yapeCents: solesToCents(mixYape),
                  cardCents: solesToCents(mixCard),
                }
              : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Error al crear cita." });
        return;
      }
      setShowNewModal(false);
      setClientName("");
      setClientPhone("");
      setDraftItems([]);
      setSelectedSlotTime("");
      setNotes("");
      setFeedback({ type: "ok", text: "Cita registrada exitosamente." });
      loadAll(selectedDate);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingAppt || submitting) return;
    setSubmitting(true);
    try {
      const baseCents = solesToCents(payAmountSoles);
      const res = await fetch(`/api/appointments/${payingAppt.id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          action: "pay",
          amountCents: baseCents,
          method: payMethod,
          cashCents: solesToCents(payMixCash),
          yapeCents: solesToCents(payMixYape),
          cardCents: solesToCents(payMixCard),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "No se pudo registrar el cobro." });
        return;
      }
      setPayingAppt(null);
      setFeedback({ type: "ok", text: "Pago registrado y ticket actualizado." });
      loadAll(selectedDate);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReleaseService = async (appointmentId: string, serviceItemId: string) => {
    const res = await fetch(`/api/appointments/${appointmentId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "release_service", serviceItemId }),
    });
    if (res.ok) {
      setFeedback({ type: "ok", text: "Especialista liberada inmediatamente en agenda." });
      loadAll(selectedDate);
    }
  };

  const handleConfirmDeletionOrExtorno = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delTarget) return;
    const action = userRole === "admin" ? "approve_extorno" : "request_service_deletion";
    const res = await fetch(`/api/appointments/${delTarget.appointmentId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        serviceItemId: delTarget.serviceItemId,
        reason: delReason,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "Error al procesar solicitud." });
      return;
    }
    setDelTarget(null);
    setDelReason("");
    setFeedback({
      type: "ok",
      text:
        userRole === "admin"
          ? "Extorno aplicado y abono redistribuido en soles enteros."
          : "Solicitud de eliminación enviada a la Dueña (Admin).",
    });
    loadAll(selectedDate);
  };

  const openTicketForAppointment = (appt: AppointmentRow) => {
    setTicketModal({
      title: "TICKET DE ATENCIÓN",
      ticketNumber: appt.ticket_number || appt.appointment_code,
      issuedAt: appt.ticket_issued_at || appt.created_at,
      clientName: appt.client_name,
      clientPhone: appt.client_phone,
      items: (appt.services || []).map((s) => ({
        name: s.service_name,
        detail: `${s.start_time}-${s.end_time} · ${s.specialist_name || "Especialista"}`,
        amountCents: s.service_price_cents,
      })),
      subtotalCents: appt.total_price_cents,
      paidCents: appt.advance_amount_cents,
      balanceCents: appt.balance_cents,
      cardSurchargeCents: appt.card_surcharge_cents,
    });
  };

  const payCardBase =
    payMethod === "tarjeta"
      ? solesToCents(payAmountSoles)
      : payMethod === "mixto"
        ? solesToCents(payMixCard)
        : 0;
  const paySurchargePreview = calculateCardSurchargeCents(payCardBase, surchargePct);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="eyebrow mb-2">Agenda</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal tracking-tight animate-title-shimmer inline-block">
            Agenda y Atención de Citas
          </h1>
          <p className="text-xs text-sub">
            Bloques de 30 min · Cita WhatsApp o Sin Cita (Walk-in) · Prorrateo exacto en soles enteros
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl bg-card border border-line p-1 shadow-soft">
            <button
              type="button"
              onClick={() => {
                const d = new Date(`${selectedDate}T12:00:00Z`);
                d.setUTCDate(d.getUTCDate() - 1);
                setSelectedDate(d.toISOString().slice(0, 10));
              }}
              aria-label="Día anterior"
              className="min-h-9 min-w-9 px-2.5 py-1 rounded-lg text-xs text-body hover:bg-lilac hover:text-plum cursor-pointer"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(getLimaNow().dateStr)}
              className="min-h-9 px-3 py-1 rounded-lg text-xs font-medium text-plum hover:bg-lilac cursor-pointer"
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => {
                const d = new Date(`${selectedDate}T12:00:00Z`);
                d.setUTCDate(d.getUTCDate() + 1);
                setSelectedDate(d.toISOString().slice(0, 10));
              }}
              aria-label="Día siguiente"
              className="min-h-9 min-w-9 px-2.5 py-1 rounded-lg text-xs text-body hover:bg-lilac hover:text-plum cursor-pointer"
            >
              →
            </button>
          </div>

          <div className="flex items-center gap-2 bg-card border border-line rounded-xl px-3 py-2 shadow-soft">
            <Calendar className="w-4 h-4 text-plum" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent text-xs text-ink outline-none tabular-nums"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="px-4 py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs flex items-center gap-1.5 cursor-pointer shadow-soft"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva Cita</span>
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

      {/* Listado de Citas del Día */}
      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando agenda">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-2xl bg-card border border-line p-5 space-y-3 shadow-soft">
              <div className="h-4 w-1/3 rounded-lg skeleton-shimmer" />
              <div className="h-3 w-2/3 rounded-lg skeleton-shimmer" />
              <div className="h-3 w-1/2 rounded-lg skeleton-shimmer" />
            </div>
          ))}
        </div>
      ) : appointments.length === 0 ? (
        <div className="p-10 text-center rounded-2xl bg-card border border-dashed border-line shadow-soft flex flex-col items-center justify-center gap-3 animate-fade-up">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/empty-salon-lineart.jpg"
            alt="Sin citas agendadas"
            width={96}
            height={96}
            loading="lazy"
            className="w-24 h-24 rounded-2xl object-contain mix-blend-multiply opacity-90"
          />
          <div className="space-y-1">
            <div className="font-display text-xl text-ink">Sin citas para el {selectedDate}</div>
            <p className="text-xs text-sub max-w-sm">
              Registra una cita por WhatsApp o una atención sin cita (walk-in) con asignación automática de especialista.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="mt-1 px-4 py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-soft"
          >
            <Plus className="w-4 h-4" />
            Agendar primera cita
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {appointments.map((appt) => (
            <div
              key={appt.id}
              className={`bg-card border rounded-2xl p-4 sm:p-5 space-y-4 ${
                appt.status === "cancelada" ? "border-rose-100 opacity-60" : "border-line"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-lg bg-paper border border-line-strong font-mono text-xs font-medium text-plum-soft">
                      {appt.appointment_code}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-line text-[11px] text-body-strong">
                      {appt.modality === "cita_whatsapp" ? "Cita WhatsApp" : "Sin Cita (Walk-in)"}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-medium ${
                        appt.payment_status === "total"
                          ? "bg-emerald-500/15 text-emerald-700"
                          : appt.payment_status === "parcial"
                            ? "bg-plum/15 text-plum-soft"
                            : "bg-line text-sub"
                      }`}
                    >
                      {appt.payment_status === "total"
                        ? "Pagado 100%"
                        : appt.payment_status === "parcial"
                          ? "Adelanto Parcial"
                          : "Sin Pago"}
                    </span>
                    <Link
                    href="/dashboard/crm/bandeja"
                    title="Abrir Bandeja WhatsApp para confirmar cita"
                    className="px-3 py-1.5 rounded-xl border border-line bg-paper hover:bg-lilac text-plum text-xs font-medium flex items-center gap-1 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </Link>

                  {appt.ticket_number && (
                      <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-700 font-mono text-[11px]">
                        Ticket {appt.ticket_number}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-medium text-ink">
                    {appt.client_name}{" "}
                    <span className="text-xs font-normal text-sub">· {appt.client_phone}</span>
                  </div>
                  <div className="text-xs text-sub flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-plum" />
                    <span>
                      {appt.start_time} – {appt.end_time} ({appt.total_duration_minutes} min)
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-right mr-2">
                    <div className="text-xs text-sub">
                      Total: <strong className="text-ink">{formatSoles(appt.total_price_cents)}</strong>
                    </div>
                    <div className="text-xs text-emerald-600">
                      Cobrado: <strong>{formatSoles(appt.advance_amount_cents)}</strong>
                    </div>
                    {appt.balance_cents > 0 && (
                      <div className="text-xs text-plum-soft">
                        Saldo: <strong>{formatSoles(appt.balance_cents)}</strong>
                      </div>
                    )}
                  </div>

                  {appt.status !== "cancelada" && appt.balance_cents > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayingAppt(appt);
                        setPayAmountSoles((appt.balance_cents / 100).toFixed(2));
                      }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-paper font-medium text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Cobrar Saldo</span>
                    </button>
                  )}

                  <Link
                    href="/dashboard/crm/bandeja"
                    title="Abrir Bandeja WhatsApp para confirmar cita"
                    className="px-3 py-1.5 rounded-xl border border-line bg-paper hover:bg-lilac text-plum text-xs font-medium flex items-center gap-1 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </Link>

                  {appt.ticket_number && (
                    <button
                      type="button"
                      onClick={() => openTicketForAppointment(appt)}
                      className="px-3 py-1.5 rounded-xl bg-line hover:bg-line-strong text-ink text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 text-plum" />
                      <span>Ticket</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Servicios individuales de la cita */}
              <div className="space-y-2">
                {(appt.services || []).map((srv) => (
                  <div
                    key={srv.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-paper border border-line/80 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-medium text-ink flex flex-wrap items-center gap-2">
                        <span>{srv.service_name}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded ${
                            srv.business_unit === "micropigmentacion"
                              ? "bg-plum/15 text-plum-soft"
                              : "bg-line text-body"
                          }`}
                        >
                          {srv.business_unit === "micropigmentacion"
                            ? srv.subcategory_name || "Micropigmentación"
                            : srv.category_name}
                        </span>
                        {srv.deletion_requested === 1 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-700 font-medium">
                            Extorno Solicitado
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-sub">
                        {srv.start_time}–{srv.end_time} · Especialista:{" "}
                        <strong className="text-body-strong">{srv.specialist_name}</strong> · Adelanto asignado:{" "}
                        <span className="text-emerald-600">{formatSoles(srv.advance_allocated_cents)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-medium text-ink mr-2">
                        {formatSoles(srv.service_price_cents)}
                      </span>
                      {appt.status !== "cancelada" && srv.status !== "completada" && (
                        <button
                          type="button"
                          onClick={() => handleReleaseService(appt.id, srv.id)}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 font-medium flex items-center gap-1 cursor-pointer"
                          title="Marcar servicio terminado y liberar especialista ahora"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Liberar</span>
                        </button>
                      )}
                      {srv.status === "completada" && (
                        <span className="text-[11px] text-emerald-600 font-medium">Liberado</span>
                      )}
                      {appt.status !== "cancelada" && (
                        <button
                          type="button"
                          onClick={() =>
                            setDelTarget({
                              appointmentId: appt.id,
                              serviceItemId: srv.id,
                              serviceName: srv.service_name,
                            })
                          }
                          className="p-1.5 rounded-lg bg-card hover:bg-rose-50 text-sub hover:text-rose-700 cursor-pointer"
                          title={
                            userRole === "admin"
                              ? "Eliminar servicio con extorno"
                              : "Solicitar eliminación a Dueña"
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Nueva Cita */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 overflow-y-auto">
          <form
            onSubmit={handleCreateAppointment}
            className="bg-card border border-line rounded-3xl max-w-3xl w-full p-5 sm:p-6 space-y-5 my-4 shadow-soft"
          >
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h2 className="font-display text-2xl font-normal text-ink flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-plum" />
                Registrar Nueva Cita ({selectedDate})
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1.5 rounded-full bg-line text-sub hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-sub block mb-1">Modalidad</label>
                <select
                  value={modality}
                  onChange={(e) => setModality(e.target.value as AppointmentModality)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                >
                  <option value="cita_whatsapp">Cita WhatsApp (Previa)</option>
                  <option value="sin_cita">Sin Cita (Walk-in)</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-sub block mb-1">Nombre completo *</label>
                <input
                  type="text"
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Ej. María Pérez"
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                />
              </div>
              <div>
                <label className="text-xs text-sub block mb-1">Celular *</label>
                <input
                  type="tel"
                  required
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="999888777"
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                />
              </div>
            </div>

            {/* Modo asignación + Selector de Servicios */}
            <div className="space-y-3 bg-paper border border-line rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-plum" />
                  Servicios y Asignación de Especialistas
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setAssignmentMode("multi")}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                      assignmentMode === "multi"
                        ? "bg-plum text-paper font-medium"
                        : "bg-card text-sub"
                    }`}
                  >
                    Multi-Especialista
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignmentMode("unico")}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                      assignmentMode === "unico"
                        ? "bg-plum text-paper font-medium"
                        : "bg-card text-sub"
                    }`}
                  >
                    Especialista Único
                  </button>
                </div>
              </div>

              {assignmentMode === "unico" && (
                <select
                  value={singleSpecialistId}
                  onChange={(e) => setSingleSpecialistId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink"
                >
                  <option value="">-- Seleccionar especialista única --</option>
                  {specialists.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.full_name} ({sp.specialty})
                    </option>
                  ))}
                </select>
              )}

              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) handleAddDraftService(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-plum-soft font-medium"
              >
                <option value="">+ Agregar servicio a la cita...</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.business_unit === "micropigmentacion" ? "MICRO" : s.category_name}] {s.name} —{" "}
                    {formatSoles(s.price_cents)} ({s.duration_minutes} min)
                  </option>
                ))}
              </select>

              {draftItems.map((item, idx) => {
                const srv = services.find((s) => s.id === item.serviceId);
                return (
                  <div
                    key={`${item.serviceId}-${idx}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-card border border-line text-xs"
                  >
                    <div>
                      <span className="font-medium text-ink">{srv?.name}</span>
                      <span className="text-sub ml-2">
                        {formatSoles(srv?.price_cents || 0)} · {srv?.duration_minutes}m
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {assignmentMode === "multi" && (
                        <select
                          value={item.specialistId}
                          onChange={(e) =>
                            setDraftItems((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, specialistId: e.target.value } : d))
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-paper border border-line text-xs text-ink"
                        >
                          {specialists.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.full_name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => setDraftItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-rose-600 hover:text-rose-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bloques de 30 minutos */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-ink block">
                Horario Disponible (Bloques 30 min · America/Lima)
              </label>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-44 overflow-y-auto p-1">
                {availableSlots.map((slot) => (
                  <button
                    key={slot.time}
                    type="button"
                    disabled={!slot.isSelectable}
                    onClick={() => setSelectedSlotTime(slot.time)}
                    title={slot.reason || `Disponible hasta ${slot.overallEndTime}`}
                    className={`py-2 px-1 rounded-xl text-xs font-medium transition ${
                      selectedSlotTime === slot.time
                        ? "bg-plum text-paper font-medium"
                        : slot.isSelectable
                          ? "bg-paper border border-line text-ink hover:border-plum/60 cursor-pointer"
                          : "bg-paper/40 border border-card text-faint line-through cursor-not-allowed"
                    }`}
                  >
                    {slot.time}
                  </button>
                ))}
              </div>
            </div>

            {/* Adelanto y Método de Pago */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-paper border border-line rounded-2xl p-4">
              <div>
                <label className="text-xs text-sub block mb-1">
                  Total Cita: <strong className="text-ink">{formatSoles(draftTotalCents)}</strong>
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={initialPaySoles}
                  onChange={(e) => setInitialPaySoles(e.target.value)}
                  placeholder="Adelanto (ej. 10)"
                  className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink"
                />
              </div>

              <div>
                <label className="text-xs text-sub block mb-1">Método de Pago</label>
                <select
                  value={initialMethod}
                  onChange={(e) => setInitialMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink"
                >
                  <option value="yape">Yape</option>
                  <option value="efectivo">Efectivo</option>
                  <option value="tarjeta">Tarjeta (+{surchargePct}%)</option>
                  <option value="mixto">Mixto</option>
                </select>
              </div>

              <div className="text-xs flex flex-col justify-center">
                {initSurchargeCents > 0 && (
                  <div className="text-plum-soft font-medium">
                    Recargo Tarjeta (+{surchargePct}%): {formatSoles(initSurchargeCents)}
                  </div>
                )}
                <div className="text-body">
                  Total a cobrar ahora: <strong>{formatSoles(initPayCents + initSurchargeCents)}</strong>
                </div>
              </div>

              {initialMethod === "mixto" && (
                <div className="sm:col-span-3 grid grid-cols-3 gap-2 pt-2 border-t border-line">
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={mixCash}
                    onChange={(e) => setMixCash(e.target.value)}
                    placeholder="Efectivo S/"
                    className="px-3 py-1.5 rounded-lg bg-card border border-line text-xs text-ink"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={mixYape}
                    onChange={(e) => setMixYape(e.target.value)}
                    placeholder="Yape S/"
                    className="px-3 py-1.5 rounded-lg bg-card border border-line text-xs text-ink"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={mixCard}
                    onChange={(e) => setMixCard(e.target.value)}
                    placeholder="Tarjeta S/"
                    className="px-3 py-1.5 rounded-lg bg-card border border-line text-xs text-ink"
                  />
                </div>
              )}
            </div>

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas internas opcionales..."
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-sm cursor-pointer"
            >
              {submitting ? "Guardando cita..." : "Confirmar y Registrar Cita"}
            </button>
          </form>
        </div>
      )}

      {/* Modal Cobro de Saldo */}
      {payingAppt && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handlePaySubmit}
            className="bg-card border border-line rounded-3xl max-w-md w-full p-5 space-y-4 shadow-soft"
          >
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="font-display text-xl font-normal text-ink">
                Registrar Cobro — {payingAppt.client_name}
              </h3>
              <button type="button" onClick={() => setPayingAppt(null)} className="text-sub">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-sub">
              Saldo pendiente actual:{" "}
              <strong className="text-plum-soft">{formatSoles(payingAppt.balance_cents)}</strong>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-sub block mb-1">Monto neto a abonar (S/)</label>
                <input
                  type="number"
                  min="0.5"
                  step="0.1"
                  required
                  value={payAmountSoles}
                  onChange={(e) => setPayAmountSoles(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-sm text-ink"
                />
              </div>

              <div>
                <label className="text-xs text-sub block mb-1">Método de Pago</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="yape">Yape</option>
                  <option value="tarjeta">Tarjeta (+{surchargePct}%)</option>
                  <option value="mixto">Mixto</option>
                </select>
              </div>

              {payMethod === "mixto" && (
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={payMixCash}
                    onChange={(e) => setPayMixCash(e.target.value)}
                    placeholder="Efectivo"
                    className="px-2.5 py-1.5 rounded-lg bg-paper border border-line text-xs text-ink"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={payMixYape}
                    onChange={(e) => setPayMixYape(e.target.value)}
                    placeholder="Yape"
                    className="px-2.5 py-1.5 rounded-lg bg-paper border border-line text-xs text-ink"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={payMixCard}
                    onChange={(e) => setPayMixCard(e.target.value)}
                    placeholder="Tarjeta"
                    className="px-2.5 py-1.5 rounded-lg bg-paper border border-line text-xs text-ink"
                  />
                </div>
              )}

              {paySurchargePreview > 0 && (
                <div className="p-2.5 rounded-xl bg-lilac border border-plum/30 text-xs text-plum-soft">
                  Recargo Tarjeta (+{surchargePct}%): <strong>{formatSoles(paySurchargePreview)}</strong> ·
                  Total POS: <strong>{formatSoles(solesToCents(payAmountSoles) + paySurchargePreview)}</strong>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-paper font-medium text-sm cursor-pointer"
            >
              Confirmar Cobro
            </button>
          </form>
        </div>
      )}

      {/* Modal Solicitud Eliminación / Extorno */}
      {delTarget && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmDeletionOrExtorno}
            className="bg-card border border-rose-500/40 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-soft"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-normal text-rose-700">
                {userRole === "admin"
                  ? "Ejecutar Extorno de Servicio"
                  : "Solicitar Eliminación a Dueña"}
              </h3>
              <button type="button" onClick={() => setDelTarget(null)} className="text-sub">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-body">
              Servicio: <strong>{delTarget.serviceName}</strong>
            </p>
            <textarea
              required
              rows={3}
              value={delReason}
              onChange={(e) => setDelReason(e.target.value)}
              placeholder="Motivo obligatorio..."
              className="w-full p-3 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-card font-medium text-xs cursor-pointer"
            >
              {userRole === "admin" ? "Aprobar y Redistribuir Abono" : "Enviar Solicitud"}
            </button>
          </form>
        </div>
      )}

      <ThermalTicketModal ticket={ticketModal} onClose={() => setTicketModal(null)} />
    </div>
  );
}
