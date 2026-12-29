"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Columns3,
  Copy,
  CreditCard,
  History,
  List,
  MessageCircle,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { ToastBanner } from "@/components/ToastBanner";
import {
  computeHalfHourAvailability,
  getEligibleSpecialists,
  getSpecialistOccupancySummary,
  isSpecialistBlockedOnDate,
} from "@/lib/availability";
import { calculateCardSurchargeCents, formatSoles, formatSolesExact, solesToCents } from "@/lib/finance-math";
import { getLimaNow, getNextOpenDate, getShiftForDate } from "@/lib/lima-time";
import { ThermalTicketModal, type TicketPayload } from "@/components/ThermalTicketModal";
import { ClientHistoryTab } from "@/components/ClientHistoryTab";
import { isAdminRole } from "@/lib/types";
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

  // Pestaña superior (Historial de Clientes solo visible para admin y superadmin)
  const [agendaTab, setAgendaTab] = useState<"agenda" | "clientes">("agenda");

  // Vista, buscador y filtros operativos de la Agenda
  const [viewMode, setViewMode] = useState<"lista" | "tablero">("lista");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterSpecialistId, setFilterSpecialistId] = useState("all");
  const [filterStatus, setFilterStatus] = useState<
    "todas" | "pendiente_cobro" | "pagadas" | "canceladas"
  >("todas");

  // Modal Nueva Cita
  const [showNewModal, setShowNewModal] = useState(false);
  const [modalDate, setModalDate] = useState(() => getLimaNow().dateStr);
  const [modalAppointments, setModalAppointments] = useState<AppointmentRow[]>([]);
  const [modalDateLoading, setModalDateLoading] = useState(false);
  const [modality, setModality] = useState<AppointmentModality>("cita_whatsapp");
  const [clientDni, setClientDni] = useState("");
  const [dniLoading, setDniLoading] = useState(false);
  const [dniNotice, setDniNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [clientFirstName, setClientFirstName] = useState("");
  const [clientLastName, setClientLastName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [assignmentMode, setAssignmentMode] = useState<"unico" | "multi">("multi");
  const [singleSpecialistId, setSingleSpecialistId] = useState("");
  const [draftItems, setDraftItems] = useState<Array<{ serviceId: string; specialistId: string }>>([]);
  const [selectedSlotTime, setSelectedSlotTime] = useState("");
  const [paymentType, setPaymentType] = useState<"adelantado" | "completo">("adelantado");
  const [initialPaySoles, setInitialPaySoles] = useState("");
  const [initialMethod, setInitialMethod] = useState<PaymentMethod>("yape");
  const [mixCash, setMixCash] = useState("");
  const [mixYape, setMixYape] = useState("");
  const [mixCard, setMixCard] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Modal Cobro de Saldo
  const [payingAppt, setPayingAppt] = useState<AppointmentRow | null>(null);
  const [payAmountSoles, setPayAmountSoles] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("efectivo");
  const [payMixCash, setPayMixCash] = useState("");
  const [payMixYape, setPayMixYape] = useState("");
  const [payMixCard, setPayMixCard] = useState("");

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

  // Abrir modal automáticamente si viene desde el acceso rápido "+ Nueva Cita" del menú lateral
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("nueva") === "1") {
      setShowNewModal(true);
      params.delete("nueva");
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);

  // Control 24h por rol: Recepcionista solo puede agendar dentro del horario laboral vigente
  const receptionScheduleBlock = useMemo(() => {
    if (isAdminRole(userRole) || !attSettings) return null;
    const lima = getLimaNow();
    const todayShift = getShiftForDate(attSettings, lima.dateStr);
    if (todayShift.isClosed) {
      return "Hoy domingo el salón está cerrado. Solo la Gerente Administradora puede agendar citas las 24 horas.";
    }
    if (lima.totalMinutes < todayShift.entryMinutes || lima.totalMinutes > todayShift.exitMinutes) {
      return `Registro de citas para recepción habilitado solo en horario laboral (${todayShift.entryTime}–${todayShift.exitTime}). Fuera de horario agenda la Gerente Administradora.`;
    }
    return null;
  }, [userRole, attSettings]);

  // Sincronizar fecha del modal al abrir: si hoy ya cerró (o es domingo apagado), saltar automáticamente al próximo día laborable
  useEffect(() => {
    if (!showNewModal) return;
    let initialDate = selectedDate;
    if (attSettings) {
      const lima = getLimaNow();
      const shift = getShiftForDate(attSettings, initialDate);
      if (shift.isClosed || (initialDate === lima.dateStr && lima.totalMinutes >= shift.exitMinutes)) {
        const nextBase = new Date(`${initialDate}T12:00:00Z`);
        if (initialDate === lima.dateStr && lima.totalMinutes >= shift.exitMinutes) {
          nextBase.setUTCDate(nextBase.getUTCDate() + 1);
        }
        initialDate = getNextOpenDate(attSettings, nextBase.toISOString().slice(0, 10));
      }
    }
    setModalDate(initialDate);
    setModalAppointments(appointments);
  }, [showNewModal, selectedDate, appointments]);

  useEffect(() => {
    if (!showNewModal) return;
    if (modalDate === selectedDate) {
      setModalAppointments(appointments);
      return;
    }
    let active = true;
    setModalDateLoading(true);
    setSelectedSlotTime("");
    fetch(`/api/appointments?date=${modalDate}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: any) => {
        if (active && d?.appointments) {
          setModalAppointments(d.appointments);
        }
      })
      .finally(() => {
        if (active) setModalDateLoading(false);
      });
    return () => {
      active = false;
    };
  }, [modalDate, showNewModal, selectedDate, appointments]);

  const selectedServiceObjects = useMemo(() => {
    const map = new Map(services.map((s) => [s.id, s]));
    return draftItems
      .map((d) => map.get(d.serviceId))
      .filter((s): s is ServiceRecord => Boolean(s));
  }, [draftItems, services]);

  const availableSlots = useMemo(() => {
    if (!attSettings) return [];
    return computeHalfHourAvailability({
      dateStr: modalDate,
      selectedServices: selectedServiceObjects,
      specialists,
      skills,
      blocks,
      appointments: modalAppointments,
      attendanceSettings: attSettings,
      forcedSpecialistId:
        assignmentMode === "unico" && singleSpecialistId ? singleSpecialistId : undefined,
      selectedSpecialistIds:
        assignmentMode === "multi" ? draftItems.map((d) => d.specialistId || undefined) : undefined,
    });
  }, [
    attSettings,
    modalDate,
    selectedServiceObjects,
    specialists,
    skills,
    blocks,
    modalAppointments,
    assignmentMode,
    singleSpecialistId,
    draftItems,
  ]);

  const selectedSlotObject = useMemo(
    () => availableSlots.find((s) => s.time === selectedSlotTime) || null,
    [availableSlots, selectedSlotTime]
  );

  // Resumen visible de ocupación de especialistas en la fecha del modal
  const relevantSpecialistsOccupancy = useMemo(() => {
    const targetIds = new Set<string>();
    if (assignmentMode === "unico" && singleSpecialistId) {
      targetIds.add(singleSpecialistId);
    } else if (draftItems.length > 0) {
      for (const d of draftItems) {
        if (d.specialistId) targetIds.add(d.specialistId);
      }
    }
    const list =
      targetIds.size > 0
        ? specialists.filter((s) => targetIds.has(s.id))
        : specialists.filter((s) => s.is_active === 1);

    return list.map((sp) => ({
      specialist: sp,
      ...getSpecialistOccupancySummary(sp.id, modalDate, modalAppointments, blocks),
    }));
  }, [assignmentMode, singleSpecialistId, draftItems, specialists, modalDate, modalAppointments, blocks]);

  const draftTotalCents = useMemo(
    () => selectedServiceObjects.reduce((acc, s) => acc + s.price_cents, 0),
    [selectedServiceObjects]
  );

  const refAdvanceSoles = Math.max(1, Math.round((salonConfig?.reference_advance_cents || 1000) / 100));

  const initPayCents =
    paymentType === "completo" ? draftTotalCents : solesToCents(initialPaySoles || "0");
  const pendingBalanceCents = Math.max(0, draftTotalCents - initPayCents);

  const handleAddDraftService = (serviceId: string) => {
    const srv = services.find((s) => s.id === serviceId);
    if (!srv) return;
    const qualified = getEligibleSpecialists(srv, specialists, skills);
    const firstAvailableQualified =
      qualified.find((sp) => !isSpecialistBlockedOnDate(sp.id, modalDate, blocks)) ||
      qualified[0] ||
      specialists[0];
    const defaultSpec = firstAvailableQualified?.id || "";
    setDraftItems((prev) => [
      ...prev,
      {
        serviceId,
        specialistId: assignmentMode === "unico" && singleSpecialistId ? singleSpecialistId : defaultSpec,
      },
    ]);
  };

  const handleLookupDni = async () => {
    const cleanDni = clientDni.replace(/\D/g, "").slice(0, 8);
    setClientDni(cleanDni);
    if (!/^\d{8}$/.test(cleanDni)) {
      setDniNotice({ type: "err", text: "Ingresa un DNI de 8 dígitos para consultar." });
      return;
    }
    setDniLoading(true);
    setDniNotice(null);
    try {
      const res = await fetch(`/api/dni?numero=${encodeURIComponent(cleanDni)}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        nombres?: string;
        apellidos?: string;
        phone?: string;
        source?: "salon" | "apiperu" | "realtime_fallback";
        cached?: boolean;
      };
      if (!res.ok) {
        setDniNotice({
          type: "err",
          text:
            data.error ||
            "No encontrado. Ingresa Nombres y Apellidos manualmente; al crear la cita quedarán guardados para futuras visitas.",
        });
        return;
      }
      if (data.nombres) setClientFirstName(data.nombres);
      if (data.apellidos) setClientLastName(data.apellidos);
      if (data.phone && !clientPhone.trim()) setClientPhone(data.phone);

      const sourceMsg =
        data.source === "salon"
          ? data.phone
            ? "Clienta encontrada en respaldo del salón (nombres, apellidos y celular cargados)."
            : "Clienta encontrada en respaldo del salón."
          : data.source === "realtime_fallback"
            ? "Datos encontrados en tiempo real (padrón actualizado)."
            : data.cached
              ? "Datos cargados al instante desde caché."
              : "Datos encontrados en API Perú.";
      setDniNotice({ type: "ok", text: sourceMsg });
    } catch {
      setDniNotice({
        type: "err",
        text: "Error de conexión al consultar DNI. Ingresa Nombres y Apellidos manualmente.",
      });
    } finally {
      setDniLoading(false);
    }
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanDni = clientDni.replace(/\D/g, "");
    const cleanPhone = clientPhone.replace(/\D/g, "");
    const fullClientName = `${clientFirstName.trim()} ${clientLastName.trim()}`.trim();

    if (cleanDni.length > 0 && cleanDni.length !== 8) {
      setFeedback({ type: "err", text: "Si ingresas DNI, debe tener exactamente 8 dígitos." });
      return;
    }
    if (!clientFirstName.trim() || !clientLastName.trim()) {
      setFeedback({ type: "err", text: "Ingresa los Nombres y Apellidos de la clienta." });
      return;
    }
    if (!/^\d{9}$/.test(cleanPhone)) {
      setFeedback({ type: "err", text: "El celular debe tener exactamente 9 dígitos numéricos." });
      return;
    }
    if (draftItems.length === 0) {
      setFeedback({ type: "err", text: "Agrega al menos un servicio." });
      return;
    }
    if (!selectedSlotTime) {
      setFeedback({ type: "err", text: "Selecciona un bloque horario de 30 min disponible." });
      return;
    }
    if (initPayCents <= 0) {
      setFeedback({
        type: "err",
        text: "Para confirmar una reserva es obligatorio registrar un pago (Adelantado o Completo).",
      });
      return;
    }
    if (initPayCents > draftTotalCents) {
      setFeedback({
        type: "err",
        text: `El pago no puede superar el total de la cita (${formatSoles(draftTotalCents)}).`,
      });
      return;
    }
    const cashCents = solesToCents(mixCash || "0");
    const yapeCents = solesToCents(mixYape || "0");
    const cardCents = solesToCents(mixCard || "0");
    if (initialMethod === "mixto" && cashCents + yapeCents + cardCents !== initPayCents) {
      setFeedback({
        type: "err",
        text: `En pago Mixto, Efectivo + Yape + Tarjeta debe sumar exactamente ${formatSoles(initPayCents)}.`,
      });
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
          clientDni: cleanDni || undefined,
          clientFirstName: clientFirstName.trim(),
          clientLastName: clientLastName.trim(),
          clientName: fullClientName,
          clientPhone: cleanPhone,
          appointmentDate: modalDate,
          startTime: selectedSlotTime,
          notes,
          services: servicesPayload,
          initialPayment: {
            amountCents: initPayCents,
            method: initialMethod,
            cashCents: initialMethod === "mixto" ? cashCents : 0,
            yapeCents: initialMethod === "mixto" ? yapeCents : 0,
            cardCents: initialMethod === "mixto" ? cardCents : 0,
          },
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Error al crear cita." });
        return;
      }
      setShowNewModal(false);
      setClientDni("");
      setDniNotice(null);
      setClientFirstName("");
      setClientLastName("");
      setClientPhone("");
      setDraftItems([]);
      setSelectedSlotTime("");
      setPaymentType("adelantado");
      setInitialPaySoles("");
      setMixCash("");
      setMixYape("");
      setMixCard("");
      setNotes("");
      setFeedback({ type: "ok", text: `Cita confirmada para el ${modalDate}.` });
      if (modalDate !== selectedDate) {
        setSelectedDate(modalDate);
      } else {
        loadAll(selectedDate);
      }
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
          cashCents: solesToCents(payMixCash || "0"),
          yapeCents: solesToCents(payMixYape || "0"),
          cardCents: solesToCents(payMixCard || "0"),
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
    const action = isAdminRole(userRole) ? "approve_extorno" : "request_service_deletion";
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
        isAdminRole(userRole)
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
    });
  };

  const handleCopyReminder = async (appt: AppointmentRow) => {
    const srvList = (appt.services || [])
      .map((s) => `• ${s.service_name} (${s.start_time}–${s.end_time})`)
      .join("\n");
    const lines = [
      `✨ *Bel Brows Centro Estética*`,
      `Hola *${appt.client_name}*, te recordamos tu cita:`,
      `📅 Fecha: *${appt.appointment_date}*`,
      `⏰ Hora: *${appt.start_time}*`,
      srvList,
      appt.balance_cents > 0
        ? `💳 Saldo pendiente: *${formatSoles(appt.balance_cents)}* (Efectivo o Yape)`
        : `✅ Cita pagada al 100%. ¡Te esperamos!`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setFeedback({ type: "ok", text: `Recordatorio de ${appt.client_name} copiado para WhatsApp.` });
    } catch {
      setFeedback({ type: "err", text: "No se pudo copiar al portapapeles." });
    }
  };

  // Resumen operativo y bloqueos activos en la fecha seleccionada
  const dayStats = useMemo(() => {
    const active = appointments.filter((a) => a.status !== "cancelada");
    const paidCount = active.filter((a) => a.payment_status === "total").length;
    const pendingBalanceCents = active.reduce((acc, a) => acc + Number(a.balance_cents || 0), 0);
    const blockedToday = blocks.filter(
      (b) => b.is_active === 1 && selectedDate >= b.start_date && selectedDate <= b.end_date
    );
    return {
      activeCount: active.length,
      paidCount,
      pendingCount: active.filter((a) => a.balance_cents > 0).length,
      pendingBalanceCents,
      blockedToday,
    };
  }, [appointments, blocks, selectedDate]);

  // Citas filtradas por búsqueda, especialista y estado de pago
  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return appointments.filter((a) => {
      if (filterStatus === "pendiente_cobro" && (a.status === "cancelada" || a.balance_cents <= 0)) {
        return false;
      }
      if (filterStatus === "pagadas" && (a.status === "cancelada" || a.payment_status !== "total")) {
        return false;
      }
      if (filterStatus === "canceladas" && a.status !== "cancelada") {
        return false;
      }
      if (filterSpecialistId !== "all") {
        const hasSpec = (a.services || []).some((s) => s.specialist_id === filterSpecialistId);
        if (!hasSpec) return false;
      }
      if (q) {
        const hay = `${a.client_name} ${a.client_phone} ${a.appointment_code}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [appointments, searchQuery, filterSpecialistId, filterStatus]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="eyebrow mb-2">Agenda</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal tracking-tight animate-title-shimmer inline-block">
            Agenda y Atención de Citas
          </h1>
          <p className="text-xs text-sub">
            Bloques de 30 min · Cita Previa WhatsApp o Sin Cita · Prorrateo exacto en soles enteros
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {agendaTab === "agenda" && (
            <>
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
            </>
          )}

          <button
            type="button"
            disabled={Boolean(receptionScheduleBlock)}
            title={receptionScheduleBlock || "Registrar una nueva cita"}
            onClick={() => setShowNewModal(true)}
            className="px-4 py-2.5 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-45 disabled:cursor-not-allowed text-paper font-medium text-xs flex items-center gap-1.5 cursor-pointer shadow-soft"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva Cita</span>
          </button>
        </div>
      </div>

      {receptionScheduleBlock && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs text-amber-800 flex items-center gap-2">
          <Clock className="w-4 h-4 shrink-0 text-amber-600" />
          <span>{receptionScheduleBlock}</span>
        </div>
      )}

      {/* Selector de pestañas (solo visible para Dueña/Admin y Superadmin) */}
      {isAdminRole(userRole) && (
        <div className="inline-flex items-center rounded-2xl bg-card border border-line p-1 shadow-soft">
          <button
            type="button"
            onClick={() => setAgendaTab("agenda")}
            className={`px-4 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
              agendaTab === "agenda"
                ? "bg-plum text-paper shadow-soft"
                : "text-body hover:text-plum hover:bg-lilac/60"
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Agenda del Día</span>
          </button>
          <button
            type="button"
            onClick={() => setAgendaTab("clientes")}
            className={`px-4 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
              agendaTab === "clientes"
                ? "bg-plum text-paper shadow-soft"
                : "text-body hover:text-plum hover:bg-lilac/60"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Historial de Clientes</span>
          </button>
        </div>
      )}

      {feedback && (
        <ToastBanner
          type={feedback.type}
          text={feedback.text}
          onClose={() => setFeedback(null)}
        />
      )}

      {agendaTab === "clientes" && isAdminRole(userRole) ? (
        <ClientHistoryTab />
      ) : (
        <>
      {/* Franja Resumen Operativo del Día (doble marco champagne) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#cddbeb] bg-gradient-to-br from-[#f9fbfe] to-[#eef4fb] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#355c82]">
              Citas Activas
            </div>
            <div className="font-display text-2xl text-ink tabular-nums mt-0.5">
              {dayStats.activeCount}
            </div>
          </div>
        </div>

        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#bfe3cc] bg-gradient-to-br from-[#f6fcf8] to-[#e6f6ec] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#15803d]">
              Pagadas 100%
            </div>
            <div className="font-display text-2xl text-[#15803d] tabular-nums mt-0.5">
              {dayStats.paidCount}
            </div>
          </div>
        </div>

        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#f2d694] bg-gradient-to-br from-[#fffdf7] to-[#fef5dc] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#b45309]">
              Por Cobrar Hoy ({dayStats.pendingCount})
            </div>
            <div className="font-display text-2xl text-[#b45309] tabular-nums mt-0.5">
              {formatSoles(dayStats.pendingBalanceCents)}
            </div>
          </div>
        </div>

        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#ddd0bc] bg-[#fffdfb] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#6d5966]">
              Permisos / Bloqueos
            </div>
            <div className="font-display text-2xl text-ink tabular-nums mt-0.5">
              {dayStats.blockedToday.length}
              <span className="text-[11px] font-sans text-sub ml-1.5">
                {dayStats.blockedToday.length === 0 ? "Equipo completo" : "con bloqueo hoy"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Barra de Búsqueda, Filtros Rápidos y Alternador Lista / Tablero por Especialista */}
      <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
        <div className="rounded-[13px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-3 flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-sub absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar clienta, celular o código..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink outline-none focus:border-plum"
            />
          </div>

          <select
            value={filterSpecialistId}
            onChange={(e) => setFilterSpecialistId(e.target.value)}
            aria-label="Filtrar por especialista"
            className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink outline-none focus:border-plum"
          >
            <option value="all">Todas las especialistas</option>
            {specialists.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.full_name}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-1 bg-paper border border-line rounded-xl p-1">
            {(
              [
                { id: "todas", label: "Todas" },
                { id: "pendiente_cobro", label: "Falta cobrar" },
                { id: "pagadas", label: "Pagadas" },
                { id: "canceladas", label: "Canceladas" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                  filterStatus === tab.id
                    ? "bg-plum text-paper shadow-soft"
                    : "text-body hover:text-plum"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-paper border border-line rounded-xl p-1 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode("lista")}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition ${
                viewMode === "lista"
                  ? "bg-plum text-paper shadow-soft"
                  : "text-body hover:text-plum"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Lista</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("tablero")}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition ${
                viewMode === "tablero"
                  ? "bg-plum text-paper shadow-soft"
                  : "text-body hover:text-plum"
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>Tablero</span>
            </button>
          </div>
        </div>
      </div>

      {/* Listado o Tablero por Especialista */}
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
      ) : viewMode === "tablero" ? (
        /* Vista Tablero por Especialista (estilo Fresha / Boulevard) */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {specialists
            .filter((sp) => filterSpecialistId === "all" || sp.id === filterSpecialistId)
            .map((sp) => {
              const block = dayStats.blockedToday.find((b) => b.specialist_id === sp.id);
              const specSlots = filteredAppointments
                .flatMap((appt) =>
                  (appt.services || [])
                    .filter((s) => s.specialist_id === sp.id)
                    .map((srv) => ({ appt, srv }))
                )
                .sort((a, b) => a.srv.start_time.localeCompare(b.srv.start_time));

              return (
                <div
                  key={sp.id}
                  className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border border-[#c9b496] shadow-soft"
                >
                  <div className="h-full rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-4 space-y-3 flex flex-col">
                    <div className="border-b border-[#e5dac9] pb-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-ink truncate">{sp.full_name}</div>
                        <div className="text-[11px] text-sub truncate">{sp.specialty}</div>
                      </div>
                      <span className="shrink-0 px-2 py-0.5 rounded-full bg-lilac text-plum text-[11px] font-semibold tabular-nums">
                        {specSlots.length}
                      </span>
                    </div>

                    {block && (
                      <div className="p-2.5 rounded-xl bg-[#feecec] border border-[#f5b8b8] text-[11px] text-[#b91c1c] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>Bloqueada: {block.reason}</span>
                      </div>
                    )}

                    {specSlots.length === 0 ? (
                      <div className="flex-1 flex items-center justify-center p-5 rounded-xl bg-[#faf6f2] border border-dashed border-[#d9cbb7] text-xs text-sub text-center">
                        Agenda libre este día
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {specSlots.map(({ appt, srv }) => (
                          <div
                            key={srv.id}
                            className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                              appt.status === "cancelada"
                                ? "bg-rose-50/50 border-rose-200 opacity-60"
                                : srv.status === "completada"
                                  ? "bg-[#f4fcf6] border-[#bfe3cc]"
                                  : "bg-[#faf6f2] border-[#e3d8ca]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono text-[11px] font-semibold text-plum tabular-nums">
                                {srv.start_time}–{srv.end_time}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                  appt.payment_status === "total"
                                    ? "bg-[#e7f7ed] text-[#15803d]"
                                    : appt.balance_cents > 0
                                      ? "bg-[#fef3c7] text-[#b45309]"
                                      : "bg-line text-sub"
                                }`}
                              >
                                {appt.payment_status === "total"
                                  ? "Pagada"
                                  : `Falta ${formatSoles(appt.balance_cents)}`}
                              </span>
                            </div>
                            <div className="font-medium text-ink truncate">{appt.client_name}</div>
                            <div className="text-[11px] text-sub truncate">{srv.service_name}</div>
                            <div className="flex items-center justify-between gap-1 pt-1">
                              <span className="font-medium text-ink tabular-nums">
                                {formatSoles(srv.service_price_cents)}
                              </span>
                              <div className="flex items-center gap-1">
                                {appt.status !== "cancelada" && appt.balance_cents > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPayingAppt(appt);
                                      setPayAmountSoles(String(Math.round(appt.balance_cents / 100)));
                                    }}
                                    className="px-2 py-1 rounded-lg bg-[#15803d] hover:bg-[#166534] text-white text-[10px] font-medium cursor-pointer"
                                  >
                                    Cobrar
                                  </button>
                                )}
                                {appt.status !== "cancelada" && srv.status !== "completada" && (
                                  <button
                                    type="button"
                                    onClick={() => handleReleaseService(appt.id, srv.id)}
                                    className="px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 text-[10px] font-medium cursor-pointer"
                                  >
                                    Liberar
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      ) : filteredAppointments.length === 0 ? (
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="p-10 text-center rounded-[18px] bg-[#fffdfb]/95 border border-dashed border-[#d9cbb7] flex flex-col items-center justify-center gap-3 animate-fade-up">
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
              <div className="font-display text-xl text-ink">
                {appointments.length === 0
                  ? `Sin citas para el ${selectedDate}`
                  : "Ninguna cita coincide con los filtros"}
              </div>
              <p className="text-xs text-sub max-w-sm">
                {appointments.length === 0
                  ? "Registra una cita por WhatsApp o una atención sin cita (walk-in) con asignación automática de especialista."
                  : "Prueba limpiando el buscador o cambiando el filtro de especialista o estado."}
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(receptionScheduleBlock)}
              onClick={() => setShowNewModal(true)}
              className="mt-1 px-4 py-2.5 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-45 disabled:cursor-not-allowed text-paper font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-soft"
            >
              <Plus className="w-4 h-4" />
              Agendar cita
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredAppointments.map((appt) => (
            <div
              key={appt.id}
              className={`p-[4px] rounded-[22px] bg-[#fffdfb]/92 backdrop-blur-[6px] border shadow-soft ${
                appt.status === "cancelada"
                  ? "border-rose-200 opacity-65"
                  : "border-[#c9b496]"
              }`}
            >
              <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e5dac9] pb-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-lg bg-paper border border-line-strong font-mono text-xs font-medium text-plum-soft">
                      {appt.appointment_code}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-line text-[11px] text-body-strong">
                      {appt.modality === "cita_whatsapp" ? "Cita Previa WhatsApp" : "Sin Cita"}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-medium ${
                        appt.payment_status === "total"
                          ? "bg-[#e7f7ed] text-[#15803d]"
                          : appt.payment_status === "parcial"
                            ? "bg-[#fef3c7] text-[#b45309]"
                            : "bg-line text-sub"
                      }`}
                    >
                      {appt.payment_status === "total"
                        ? "Pagado 100%"
                        : appt.payment_status === "parcial"
                          ? "Adelanto Parcial"
                          : "Sin Pago"}
                    </span>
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
                    <div className="text-xs text-[#15803d]">
                      Cobrado: <strong>{formatSoles(appt.advance_amount_cents)}</strong>
                    </div>
                    {appt.balance_cents > 0 && (
                      <div className="text-xs text-[#b45309]">
                        Saldo: <strong>{formatSoles(appt.balance_cents)}</strong>
                      </div>
                    )}
                  </div>

                  {appt.status !== "cancelada" && appt.balance_cents > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayingAppt(appt);
                        setPayAmountSoles(String(Math.round(appt.balance_cents / 100)));
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#15803d] hover:bg-[#166534] text-white font-medium text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Cobrar Saldo</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyReminder(appt)}
                    title="Copiar mensaje de recordatorio listo para WhatsApp"
                    className="px-3 py-1.5 rounded-xl border border-[#a9d7ba] bg-[#f4fcf6] hover:bg-[#e5f6eb] text-[#15803d] text-xs font-medium flex items-center gap-1 transition cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Recordatorio</span>
                  </button>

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
                            isAdminRole(userRole)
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
            </div>
          ))}
        </div>
      )}
        </>
      )}

      {/* Modal Nueva Cita — Barra lateral visible en desktop + 100% Responsivo en móvil */}
      {showNewModal && (
        <div className="fixed inset-0 lg:left-[292px] z-[60] bg-ink/40 backdrop-blur-sm flex items-start sm:items-center justify-center p-2.5 sm:p-5 lg:p-8 overflow-y-auto no-scrollbar">
          <div className="p-[4px] rounded-[26px] bg-[#fffdfb]/95 border border-[#c9b496] shadow-2xl max-w-5xl w-full my-auto">
            <form
              onSubmit={handleCreateAppointment}
              className="rounded-[22px] border border-[#ddd0bc] bg-[#fffdfb] p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto no-scrollbar"
            >
              {/* Cabecera del Modal */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5dac9] pb-3">
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-normal text-ink flex items-center gap-2">
                    <UserPlus className="w-5 h-5 text-plum shrink-0" />
                    Registrar Nueva Cita
                  </h2>
                  <p className="text-[11px] text-sub">
                    Elige modalidad, fecha y disponibilidad real · Confirma con pago
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  <div className="inline-flex rounded-xl p-0.5 bg-paper border border-[#c9b496] text-[11px]">
                    <button
                      type="button"
                      onClick={() => setModality("cita_whatsapp")}
                      className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                        modality === "cita_whatsapp"
                          ? "bg-plum text-paper"
                          : "text-sub hover:text-ink"
                      }`}
                    >
                      Cita Previa WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => setModality("sin_cita")}
                      className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                        modality === "sin_cita"
                          ? "bg-plum text-paper"
                          : "text-sub hover:text-ink"
                      }`}
                    >
                      Sin Cita
                    </button>
                  </div>
                  <label className="flex items-center gap-2 bg-paper border border-[#c9b496] rounded-xl px-3 py-1.5 text-xs">
                    <span className="text-[11px] font-medium text-sub">Fecha:</span>
                    <input
                      type="date"
                      value={modalDate}
                      min={getLimaNow().dateStr}
                      onChange={(e) => setModalDate(e.target.value)}
                      className="bg-transparent text-xs font-semibold text-ink outline-none cursor-pointer"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewModal(false)}
                    className="p-2 rounded-full bg-line text-sub hover:text-ink cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Cuerpo en 2 columnas equilibradas en desktop / 1 columna fluida en celular */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* COLUMNA IZQUIERDA (7/12): Clienta + Servicios + Disponibilidad y Horarios */}
                <div className="lg:col-span-7 space-y-4">
                  {/* Bloque 1: Datos de la Clienta */}
                  <div className="rounded-2xl bg-paper/75 border border-line p-3.5 sm:p-4 space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-sub">
                          DNI (Opcional — autocompleta Nombres y Apellidos)
                        </label>
                        <span className="text-[10px] font-mono text-sub">{clientDni.length}/8</span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={8}
                          value={clientDni}
                          onChange={(e) => {
                            const val = e.target.value.replace(/\D/g, "").slice(0, 8);
                            setClientDni(val);
                            if (dniNotice) setDniNotice(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && clientDni.length === 8) {
                              e.preventDefault();
                              void handleLookupDni();
                            }
                          }}
                          placeholder="Ej. 72345678"
                          className="flex-1 px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink font-mono tracking-wider"
                        />
                        <button
                          type="button"
                          disabled={dniLoading || clientDni.length !== 8}
                          onClick={() => void handleLookupDni()}
                          className="px-4 py-2 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-50 text-paper text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Search className="w-3.5 h-3.5" />
                          {dniLoading ? "Consultando..." : "Consultar DNI"}
                        </button>
                      </div>
                      {dniNotice && (
                        <p
                          className={`mt-1 text-[11px] ${
                            dniNotice.type === "ok" ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {dniNotice.text}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-xs text-sub block mb-1">Nombres *</label>
                        <input
                          type="text"
                          required
                          value={clientFirstName}
                          onChange={(e) => setClientFirstName(e.target.value)}
                          placeholder="Ej. María Fernanda"
                          className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-sub block mb-1">Apellidos *</label>
                        <input
                          type="text"
                          required
                          value={clientLastName}
                          onChange={(e) => setClientLastName(e.target.value)}
                          placeholder="Ej. Pérez Gómez"
                          className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs text-sub">Celular *</label>
                          <span
                            className={`text-[10px] font-mono ${
                              clientPhone.length === 9 ? "text-emerald-700 font-semibold" : "text-sub"
                            }`}
                          >
                            {clientPhone.length}/9
                          </span>
                        </div>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={9}
                          pattern="[0-9]{9}"
                          required
                          value={clientPhone}
                          onChange={(e) =>
                            setClientPhone(e.target.value.replace(/\D/g, "").slice(0, 9))
                          }
                          placeholder="Ej. 987654321"
                          className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink font-mono tracking-wider"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Bloque 2: Servicios y Asignación de Especialistas */}
                  <div className="space-y-3 bg-paper/75 border border-line rounded-2xl p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-plum" />
                        Servicios y Especialistas
                      </span>
                      <div className="inline-flex rounded-xl p-0.5 bg-card border border-line text-[11px]">
                        <button
                          type="button"
                          onClick={() => setAssignmentMode("multi")}
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                            assignmentMode === "multi"
                              ? "bg-plum text-paper font-medium"
                              : "text-sub hover:text-ink"
                          }`}
                        >
                          Multi-Especialista
                        </button>
                        <button
                          type="button"
                          onClick={() => setAssignmentMode("unico")}
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                            assignmentMode === "unico"
                              ? "bg-plum text-paper font-medium"
                              : "text-sub hover:text-ink"
                          }`}
                        >
                          Especialista Único
                        </button>
                      </div>
                    </div>

                    {assignmentMode === "unico" && (() => {
                      const activeSpecs = specialists.filter((sp) => sp.is_active === 1);
                      const qualifiedForAll =
                        selectedServiceObjects.length > 0
                          ? activeSpecs.filter((sp) =>
                              selectedServiceObjects.every((srv) =>
                                getEligibleSpecialists(srv, activeSpecs, skills).some(
                                  (q) => q.id === sp.id
                                )
                              )
                            )
                          : activeSpecs;
                      const qualifiedIds = new Set(qualifiedForAll.map((q) => q.id));
                      const otherSpecs = activeSpecs.filter((sp) => !qualifiedIds.has(sp.id));

                      const cleanSpecName = (name: string) =>
                        name.replace(/\s*\([^)]*\)\s*/g, "").trim() || name;

                      const chosenSpec = activeSpecs.find((sp) => sp.id === singleSpecialistId);
                      const mismatchedServices =
                        chosenSpec && selectedServiceObjects.length > 0
                          ? selectedServiceObjects.filter(
                              (srv) =>
                                !getEligibleSpecialists(srv, activeSpecs, skills).some(
                                  (q) => q.id === chosenSpec.id
                                )
                            )
                          : [];

                      return (
                        <div className="space-y-2">
                          <select
                            value={singleSpecialistId}
                            onChange={(e) => setSingleSpecialistId(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink"
                          >
                            <option value="">-- Seleccionar especialista única --</option>
                            {qualifiedForAll.length > 0 && (
                              <optgroup label="★ Calificadas">
                                {qualifiedForAll.map((sp) => (
                                  <option key={sp.id} value={sp.id}>
                                    {cleanSpecName(sp.full_name)} — {sp.specialty}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {otherSpecs.length > 0 && (
                              <optgroup label="Suplencia">
                                {otherSpecs.map((sp) => (
                                  <option key={sp.id} value={sp.id}>
                                    {cleanSpecName(sp.full_name)} — {sp.specialty}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>

                          {chosenSpec && mismatchedServices.length > 0 && (
                            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div>
                                <strong>{cleanSpecName(chosenSpec.full_name)}</strong> no tiene
                                registrada la especialidad para:{" "}
                                <span className="font-semibold">
                                  {mismatchedServices.map((s) => s.name).join(", ")}
                                </span>
                                .
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setAssignmentMode("multi");
                                  setDraftItems((prev) =>
                                    prev.map((d) => {
                                      const srv = services.find((s) => s.id === d.serviceId);
                                      if (!srv) return d;
                                      const q = getEligibleSpecialists(srv, activeSpecs, skills);
                                      const best =
                                        q.find((sp) => !isSpecialistBlockedOnDate(sp.id, modalDate, blocks)) ||
                                        q[0];
                                      return best ? { ...d, specialistId: best.id } : d;
                                    })
                                  );
                                }}
                                className="px-2.5 py-1 rounded-lg bg-plum text-paper text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer hover:bg-plum-soft"
                              >
                                Cambiar a Multi-Especialista
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {(() => {
                      const activeSpecs = specialists.filter((sp) => sp.is_active === 1);
                      const chosenSpec =
                        assignmentMode === "unico" && singleSpecialistId
                          ? activeSpecs.find((sp) => sp.id === singleSpecialistId)
                          : null;
                      const cleanSpecName = (name: string) =>
                        name.replace(/\s*\([^)]*\)\s*/g, "").trim() || name;

                      const matchingServices = chosenSpec
                        ? services.filter((s) =>
                            getEligibleSpecialists(s, activeSpecs, skills).some(
                              (q) => q.id === chosenSpec.id
                            )
                          )
                        : [];
                      const matchingIds = new Set(matchingServices.map((s) => s.id));
                      const otherServices = chosenSpec
                        ? services.filter((s) => !matchingIds.has(s.id))
                        : services;

                      return (
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) handleAddDraftService(e.target.value);
                          }}
                          className="w-full px-3 py-2.5 rounded-xl bg-card border border-[#c9b496] text-xs text-plum font-medium"
                        >
                          <option value="">+ Agregar servicio a la cita...</option>
                          {chosenSpec && matchingServices.length > 0 && (
                            <optgroup label={`★ Servicios de ${cleanSpecName(chosenSpec.full_name)}`}>
                              {matchingServices.map((s) => (
                                <option key={s.id} value={s.id}>
                                  [{s.business_unit === "micropigmentacion" ? "MICRO" : s.category_name}]{" "}
                                  {s.name} — {formatSoles(s.price_cents)} ({s.duration_minutes} min)
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {chosenSpec ? (
                            otherServices.length > 0 && (
                              <optgroup label="Otros servicios (otra especialidad)">
                                {otherServices.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    [{s.business_unit === "micropigmentacion" ? "MICRO" : s.category_name}]{" "}
                                    {s.name} — {formatSoles(s.price_cents)} ({s.duration_minutes} min)
                                  </option>
                                ))}
                              </optgroup>
                            )
                          ) : (
                            services.map((s) => (
                              <option key={s.id} value={s.id}>
                                [{s.business_unit === "micropigmentacion" ? "MICRO" : s.category_name}]{" "}
                                {s.name} — {formatSoles(s.price_cents)} ({s.duration_minutes} min)
                              </option>
                            ))
                          )}
                        </select>
                      );
                    })()}

                    {draftItems.length > 0 && (
                      <div className="rounded-xl bg-card border border-line divide-y divide-line overflow-hidden">
                        {draftItems.map((item, idx) => {
                          const srv = services.find((s) => s.id === item.serviceId);
                          const activeSpecs = specialists.filter((sp) => sp.is_active === 1);
                          const qualified = srv
                            ? getEligibleSpecialists(srv, activeSpecs, skills)
                            : activeSpecs;
                          const qualifiedIds = new Set(qualified.map((q) => q.id));
                          const others = activeSpecs.filter((sp) => !qualifiedIds.has(sp.id));
                          const isSub =
                            assignmentMode === "multi"
                              ? Boolean(item.specialistId) && !qualifiedIds.has(item.specialistId)
                              : Boolean(singleSpecialistId) && !qualifiedIds.has(singleSpecialistId);
                          const cleanName = (name: string) =>
                            name.replace(/\s*\([^)]*\)\s*/g, "").trim() || name;

                          return (
                            <div
                              key={`${item.serviceId}-${idx}`}
                              className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-paper/40 transition-colors"
                            >
                              <div className="flex-1 min-w-0">
                                <div className="font-medium text-ink truncate" title={srv?.name}>
                                  {srv?.name}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-sub mt-0.5">
                                  <span>
                                    {formatSoles(srv?.price_cents || 0)} · {srv?.duration_minutes} min
                                  </span>
                                  {isSub && (
                                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-medium">
                                      {assignmentMode === "unico" ? "Otra especialidad" : "Suplencia"}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {assignmentMode === "multi" && (
                                  <select
                                    value={item.specialistId}
                                    onChange={(e) =>
                                      setDraftItems((prev) =>
                                        prev.map((d, i) =>
                                          i === idx ? { ...d, specialistId: e.target.value } : d
                                        )
                                      )
                                    }
                                    className="w-36 sm:w-44 px-2.5 py-1.5 rounded-lg bg-paper border border-line text-xs text-ink truncate"
                                  >
                                    {qualified.length > 0 && (
                                      <optgroup label="★ Calificadas">
                                        {qualified.map((sp) => (
                                          <option key={sp.id} value={sp.id}>
                                            {cleanName(sp.full_name)}
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                    {others.length > 0 && (
                                      <optgroup label="Suplencia">
                                        {others.map((sp) => (
                                          <option key={sp.id} value={sp.id}>
                                            {cleanName(sp.full_name)}
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                  </select>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="p-1 rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                                  title="Quitar servicio"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Bloque 3: Disponibilidad Real + Bloques de 30 minutos */}
                  <div className="space-y-2.5">
                    <div className="rounded-xl bg-[#faf5ee] border border-[#e3d5c3] p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold uppercase tracking-[0.14em] text-plum">
                          Disponibilidad real el {modalDate}
                        </span>
                        {modalDateLoading && (
                          <span className="text-sub animate-pulse">Actualizando...</span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {relevantSpecialistsOccupancy.map(
                          ({ specialist, blockedReason, busyRanges }) => (
                            <div
                              key={specialist.id}
                              className={`px-2.5 py-1 rounded-lg text-[11px] border ${
                                blockedReason
                                  ? "bg-rose-50 border-rose-200 text-rose-800"
                                  : busyRanges.length > 0
                                    ? "bg-amber-50/80 border-amber-200 text-amber-900"
                                    : "bg-emerald-50/80 border-emerald-200 text-emerald-800"
                              }`}
                            >
                              <strong>{specialist.full_name.split(" ")[0]}:</strong>{" "}
                              {blockedReason
                                ? `Bloqueada (${blockedReason})`
                                : busyRanges.length === 0
                                  ? "Libre todo el día"
                                  : `Ocupada ${busyRanges.map((r) => `${r.start}–${r.end}`).join(", ")}`}
                            </div>
                          )
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-ink">
                        Horario Disponible (Bloques 30 min)
                      </label>
                      {selectedSlotObject?.overallEndTime && (
                        <span className="text-[11px] font-semibold text-plum">
                          {selectedSlotTime} → {selectedSlotObject.overallEndTime}
                        </span>
                      )}
                    </div>

                    {availableSlots.length === 0 ? (
                      <div className="rounded-xl bg-rose-50/70 border border-rose-200 px-3.5 py-3 text-xs text-rose-800">
                        Los domingos están deshabilitados actualmente en Configuración. Selecciona otro día laborable arriba o habilita el horario de domingo en <strong>Catálogos y Config</strong>.
                      </div>
                    ) : (
                    <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 max-h-40 overflow-y-auto no-scrollbar p-0.5">
                      {availableSlots.map((slot) => (
                        <button
                          key={slot.time}
                          type="button"
                          disabled={!slot.isSelectable}
                          onClick={() => setSelectedSlotTime(slot.time)}
                          title={slot.reason || `Disponible hasta ${slot.overallEndTime}`}
                          className={`py-2 px-1 rounded-xl text-xs font-medium transition ${
                            selectedSlotTime === slot.time
                              ? "bg-plum text-paper font-semibold shadow-xs"
                              : slot.isSelectable
                                ? "bg-paper border border-line text-ink hover:border-plum/60 cursor-pointer"
                                : "bg-paper/40 border border-card text-faint line-through cursor-not-allowed"
                          }`}
                        >
                          {slot.time}
                        </button>
                      ))}
                    </div>
                    )}
                  </div>
                </div>

                {/* COLUMNA DERECHA (5/12): Resumen + Pago Obligatorio Efecto Espejo + Confirmar */}
                <div className="lg:col-span-5 space-y-3.5 lg:sticky lg:top-0">
                  {/* Resumen en vivo de la cita */}
                  <div className="rounded-2xl bg-gradient-to-b from-[#faf5ee] to-[#f4ece2] border border-[#d8c7b0] p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between border-b border-[#e3d5c3] pb-2">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-plum">
                        Resumen de Reserva
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-ink">
                        {modalDate} {selectedSlotTime ? `· ${selectedSlotTime}` : ""}
                      </span>
                    </div>

                    {selectedSlotObject?.plans && selectedSlotObject.plans.length > 0 ? (
                      <div className="space-y-1">
                        {selectedSlotObject.plans.map((p, i) => (
                          <div
                            key={`${p.serviceId}-${i}`}
                            className="flex items-center justify-between text-[11px] bg-white/75 border border-[#e5dac9] rounded-lg px-2.5 py-1"
                          >
                            <span className="truncate font-medium text-ink">
                              {p.startTime}–{p.endTime} · {p.serviceName}
                            </span>
                            <span className="text-sub ml-2 shrink-0">
                              {p.specialistName.split(" ")[0]}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-sub">
                        Agrega servicios y elige un horario para ver el itinerario exacto.
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-[#e3d5c3]">
                      <span className="font-medium text-sub">Total de la cita</span>
                      <span className="font-display text-2xl text-ink tabular-nums">
                        {formatSoles(draftTotalCents)}
                      </span>
                    </div>
                  </div>

                  {/* Modalidad de Pago Obligatoria */}
                  <div className="space-y-3 bg-paper border border-[#d8c7b0] rounded-2xl p-4">
                    <div className="text-xs font-semibold text-ink">
                      Modalidad de Pago (Obligatorio)
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentType("adelantado");
                          setMixCash("");
                          setMixYape("");
                        }}
                        className={`py-2.5 px-2.5 rounded-xl font-semibold border transition cursor-pointer ${
                          paymentType === "adelantado"
                            ? "bg-plum text-paper border-plum shadow-soft"
                            : "bg-card text-body border-line hover:border-plum/50"
                        }`}
                      >
                        Pago Adelantado
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentType("completo");
                          setMixCash("");
                          setMixYape("");
                        }}
                        className={`py-2.5 px-2.5 rounded-xl font-semibold border transition cursor-pointer ${
                          paymentType === "completo"
                            ? "bg-[#15803d] text-white border-[#15803d] shadow-soft"
                            : "bg-card text-body border-line hover:border-emerald-400"
                        }`}
                      >
                        Pago Completo
                      </button>
                    </div>

                    {paymentType === "adelantado" && (
                      <div className="space-y-2">
                        <div>
                          <label className="text-[11px] text-sub block mb-1">
                            Monto de adelanto (S/ enteros) *
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            inputMode="numeric"
                            required
                            value={initialPaySoles}
                            onChange={(e) => {
                              setInitialPaySoles(e.target.value);
                              setMixCash("");
                              setMixYape("");
                            }}
                            placeholder={`Ej. ${refAdvanceSoles}`}
                            className="w-full px-3 py-2 rounded-xl bg-card border border-line text-xs text-ink font-semibold"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px] bg-card border border-line rounded-xl p-2.5">
                          <div>
                            <span className="text-sub block">Cobra ahora</span>
                            <strong className="text-[#15803d] text-xs">
                              {formatSoles(initPayCents)}
                            </strong>
                          </div>
                          <div className="text-right">
                            <span className="text-sub block">Saldo en salón</span>
                            <strong className="text-plum text-xs">
                              {formatSoles(pendingBalanceCents)}
                            </strong>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 4 Botones Efecto Cristal / Espejo: Efectivo, Yape, Tarjeta (+3%) y Mixto */}
                    {(() => {
                      const cardPct = Number(salonConfig?.card_surcharge_pct ?? 3.0);
                      const cardBase =
                        initialMethod === "tarjeta"
                          ? initPayCents
                          : initialMethod === "mixto"
                            ? solesToCents(mixCard || "0")
                            : 0;
                      const cardSurcharge = calculateCardSurchargeCents(cardBase, cardPct);
                      const totalToCharge = initPayCents + cardSurcharge;
                      return (
                        <>
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-medium text-sub block">
                              Medio de pago ({paymentType === "completo" ? "Pago Completo" : "Adelanto"})
                            </label>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => setInitialMethod("efectivo")}
                                className={`relative overflow-hidden py-2.5 px-2 rounded-xl font-semibold transition-all cursor-pointer backdrop-blur-sm ${
                                  initialMethod === "efectivo"
                                    ? "bg-gradient-to-b from-[#22a055] via-[#15803d] to-[#116530] text-white border border-emerald-300/80 shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),0_8px_18px_-6px_rgba(21,128,61,0.55)] scale-[1.01]"
                                    : "bg-gradient-to-b from-[#f4fcf6] to-[#e4f6ea] text-[#14532d] border border-[#a9d7ba] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:border-[#15803d]"
                                }`}
                              >
                                <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent" />
                                <span className="relative z-10">Efectivo</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setInitialMethod("yape")}
                                className={`relative overflow-hidden py-2.5 px-2 rounded-xl font-semibold transition-all cursor-pointer backdrop-blur-sm ${
                                  initialMethod === "yape"
                                    ? "bg-gradient-to-b from-[#9434a8] via-[#742284] to-[#571763] text-white border border-purple-300/80 shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),0_8px_18px_-6px_rgba(116,34,132,0.58)] scale-[1.01]"
                                    : "bg-gradient-to-b from-[#faf5fd] to-[#f0e3f7] text-[#5b1a68] border border-[#cfaee6] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:border-[#742284]"
                                }`}
                              >
                                <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent" />
                                <span className="relative z-10">Yape</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setInitialMethod("tarjeta")}
                                className={`relative overflow-hidden py-2.5 px-2 rounded-xl font-semibold transition-all cursor-pointer backdrop-blur-sm ${
                                  initialMethod === "tarjeta"
                                    ? "bg-gradient-to-b from-[#0284c7] via-[#0369a1] to-[#075985] text-white border border-sky-300/80 shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),0_8px_18px_-6px_rgba(3,105,161,0.55)] scale-[1.01]"
                                    : "bg-gradient-to-b from-[#f0f9ff] to-[#e0f2fe] text-[#075985] border border-[#93c5fd] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:border-[#0284c7]"
                                }`}
                              >
                                <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent" />
                                <span className="relative z-10">Tarjeta +{cardPct}%</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setInitialMethod("mixto")}
                                className={`relative overflow-hidden py-2.5 px-2 rounded-xl font-semibold transition-all cursor-pointer backdrop-blur-sm ${
                                  initialMethod === "mixto"
                                    ? "bg-gradient-to-r from-[#15803d] via-[#0369a1] to-[#742284] text-white border border-white/60 shadow-[inset_0_1px_1px_rgba(255,255,255,0.5),0_8px_18px_-6px_rgba(75,46,82,0.55)] scale-[1.01]"
                                    : "bg-gradient-to-r from-[#eefaf2] via-[#f0f9ff] to-[#f4e8fa] text-ink border border-[#cbb8d4] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:border-plum"
                                }`}
                              >
                                <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent" />
                                <span className="relative z-10">Mixto</span>
                              </button>
                            </div>
                          </div>

                          {initialMethod === "mixto" && (
                            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-line">
                              <div>
                                <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#15803d] block mb-1">
                                  Efectivo (S/)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  inputMode="numeric"
                                  value={mixCash}
                                  onChange={(e) => setMixCash(e.target.value)}
                                  placeholder="Ej. 30"
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#f4fcf6] border border-[#a9d7ba] text-xs text-[#14532d] font-medium"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#742284] block mb-1">
                                  Yape (S/)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  inputMode="numeric"
                                  value={mixYape}
                                  onChange={(e) => setMixYape(e.target.value)}
                                  placeholder="Ej. 20"
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#faf5fd] border border-[#cfaee6] text-xs text-[#5b1a68] font-medium"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#0369a1] block mb-1">
                                  Tarjeta (S/)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  inputMode="numeric"
                                  value={mixCard}
                                  onChange={(e) => setMixCard(e.target.value)}
                                  placeholder="Ej. 40"
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#f0f9ff] border border-[#93c5fd] text-xs text-[#075985] font-medium"
                                />
                              </div>
                            </div>
                          )}

                          {cardSurcharge > 0 && (
                            <div className="rounded-xl bg-[#f0f9ff] border border-[#93c5fd] px-3 py-2 text-xs text-[#075985] space-y-0.5 tabular-nums">
                              <div className="flex justify-between">
                                <span>Monto base:</span>
                                <strong>{formatSoles(initPayCents)}</strong>
                              </div>
                              <div className="flex justify-between">
                                <span>Recargo Tarjeta (+{cardPct}%):</span>
                                <strong>+ {formatSolesExact(cardSurcharge)}</strong>
                              </div>
                              <div className="flex justify-between border-t border-[#bae6fd] pt-1 text-sm font-bold text-[#0369a1]">
                                <span>Total a cobrar:</span>
                                <span>{formatSolesExact(totalToCharge)}</span>
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Notas internas opcionales..."
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                  />

                  {(() => {
                    const cardPct = Number(salonConfig?.card_surcharge_pct ?? 3.0);
                    const cardBase =
                      initialMethod === "tarjeta"
                        ? initPayCents
                        : initialMethod === "mixto"
                          ? solesToCents(mixCard || "0")
                          : 0;
                    const totalBtn = initPayCents + calculateCardSurchargeCents(cardBase, cardPct);
                    return (
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-3 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-60 text-paper font-semibold text-sm shadow-soft cursor-pointer"
                      >
                        {submitting
                          ? "Guardando cita..."
                          : initPayCents > 0
                            ? `Confirmar Cita · Cobrar ${formatSolesExact(totalBtn)}`
                            : "Confirmar y Registrar Cita"}
                      </button>
                    );
                  })()}
                </div>
              </div>
            </form>
          </div>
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
                  min="1"
                  step="1" inputMode="numeric"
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
                  <option value="tarjeta">
                    Tarjeta (+{Number(salonConfig?.card_surcharge_pct ?? 3)}%)
                  </option>
                  <option value="mixto">Mixto (Efectivo / Yape / Tarjeta)</option>
                </select>
              </div>

              {payMethod === "mixto" && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#15803d] block mb-1">
                      Efectivo (S/)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      value={payMixCash}
                      onChange={(e) => setPayMixCash(e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#f4fcf6] border border-[#a9d7ba] text-xs text-[#14532d] font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#742284] block mb-1">
                      Yape (S/)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      value={payMixYape}
                      onChange={(e) => setPayMixYape(e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#faf5fd] border border-[#cfaee6] text-xs text-[#5b1a68] font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#0369a1] block mb-1">
                      Tarjeta (S/)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      value={payMixCard}
                      onChange={(e) => setPayMixCard(e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#f0f9ff] border border-[#93c5fd] text-xs text-[#075985] font-medium"
                    />
                  </div>
                </div>
              )}

              {(() => {
                const base = solesToCents(payAmountSoles || "0");
                const cardPct = Number(salonConfig?.card_surcharge_pct ?? 3.0);
                const cardBase =
                  payMethod === "tarjeta"
                    ? base
                    : payMethod === "mixto"
                      ? solesToCents(payMixCard || "0")
                      : 0;
                const surcharge = calculateCardSurchargeCents(cardBase, cardPct);
                if (surcharge <= 0) return null;
                return (
                  <div className="rounded-xl bg-[#f0f9ff] border border-[#93c5fd] px-3 py-2 text-xs text-[#075985] space-y-0.5 tabular-nums">
                    <div className="flex justify-between">
                      <span>Monto neto:</span>
                      <strong>{formatSoles(base)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Recargo Tarjeta (+{cardPct}%):</span>
                      <strong>+ {formatSolesExact(surcharge)}</strong>
                    </div>
                    <div className="flex justify-between border-t border-[#bae6fd] pt-1 text-sm font-bold text-[#0369a1]">
                      <span>Total a cobrar en POS:</span>
                      <span>{formatSolesExact(base + surcharge)}</span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {(() => {
              const base = solesToCents(payAmountSoles || "0");
              const cardPct = Number(salonConfig?.card_surcharge_pct ?? 3.0);
              const cardBase =
                payMethod === "tarjeta"
                  ? base
                  : payMethod === "mixto"
                    ? solesToCents(payMixCard || "0")
                    : 0;
              const total = base + calculateCardSurchargeCents(cardBase, cardPct);
              return (
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-paper font-medium text-sm cursor-pointer"
                >
                  {base > 0 ? `Confirmar Cobro · ${formatSolesExact(total)}` : "Confirmar Cobro"}
                </button>
              );
            })()}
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
                {isAdminRole(userRole)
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
              {isAdminRole(userRole) ? "Aprobar y Redistribuir Abono" : "Enviar Solicitud"}
            </button>
          </form>
        </div>
      )}

      <ThermalTicketModal ticket={ticketModal} onClose={() => setTicketModal(null)} />
    </div>
  );
}
