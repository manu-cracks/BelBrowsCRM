"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  History,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import { formatSoles } from "@/lib/finance-math";
import { renderFullQrBadgeDataUrl } from "@/lib/qr-badge-canvas";
import {
  formatDurationExtended,
  getLimaNow,
  timeToMinutes,
} from "@/lib/lima-time";
import { isAdminRole, type BreakReason, type PeriodType, type SpecialistRecord, type UserRole } from "@/lib/types";

interface AttendanceBreakRow {
  id: string;
  attendance_id: string;
  reason: string;
  start_time: string;
  end_time: string | null;
  duration_minutes: number | null;
}

interface AttendanceRow {
  id: string;
  specialist_id: string;
  specialist_name: string;
  specialty: string;
  qr_code: string;
  specialist_active?: number;
  work_date: string;
  check_in: string;
  check_out: string | null;
  status: string;
  tardy_minutes: number;
  absence_minutes: number;
  owed_minutes: number;
  overtime_minutes: number;
  exit_type: string | null;
  exit_reason: string | null;
  breaks: AttendanceBreakRow[];
}

interface CommissionSummary {
  servicesCount: number;
  commissionCents: number;
  revenueCents: number;
}

interface AdjustmentLogRow {
  id: string;
  entityId: string;
  actorName: string;
  createdAt: string;
  specialistId?: string;
  specialistName?: string;
  workDate?: string;
  notes?: string;
  before?: Record<string, any> | null;
  after?: Record<string, any> | null;
}

const BREAK_REASON_LABELS: Record<string, string> = {
  almuerzo: "Almuerzo",
  medico: "Médico",
  personal: "Personal",
  familiar: "Familiar",
  otros: "Otros",
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  presente: {
    label: "Presente",
    cls: "bg-emerald-500/15 text-emerald-700 border border-emerald-500/30",
  },
  tardanza: {
    label: "Tardanza",
    cls: "bg-amber-500/15 text-amber-800 border border-amber-500/35",
  },
  en_permiso: {
    label: "En permiso",
    cls: "bg-sky-500/15 text-sky-700 border border-sky-500/30",
  },
  salida_emergencia: {
    label: "Emergencia",
    cls: "bg-rose-500/15 text-rose-700 border border-rose-500/35",
  },
  falta: {
    label: "Falta",
    cls: "bg-red-100 text-red-800 border border-red-300",
  },
};

function computeNetWorkedMinutes(a: AttendanceRow): number {
  if (!a.check_in || !a.check_out) return 0;
  const gross = Math.max(0, timeToMinutes(a.check_out) - timeToMinutes(a.check_in));
  return Math.max(0, gross - Math.max(0, Number(a.absence_minutes || 0)));
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "BB";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatLivePauseElapsed(startHHMM: string, nowSecOfDay: number): string {
  const startSec = timeToMinutes(startHHMM) * 60;
  const diff = Math.max(0, nowSecOfDay - startSec);
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export default function AsistenciaPage() {
  const [activeTab, setActiveTab] = useState<"marcacion" | "nomina" | "ajustes">("marcacion");
  const [period, setPeriod] = useState<PeriodType>("diario");
  const [date, setDate] = useState(() => getLimaNow().dateStr);
  const [rangeLabel, setRangeLabel] = useState("");
  const [userRole, setUserRole] = useState<UserRole>("recepcionista");
  const [allSpecialists, setAllSpecialists] = useState<SpecialistRecord[]>([]);
  const [attendances, setAttendances] = useState<AttendanceRow[]>([]);
  const [commissionsBySpec, setCommissionsBySpec] = useState<Record<string, CommissionSummary>>({});
  const [adjustments, setAdjustments] = useState<AdjustmentLogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Reloj en segundos para pausas en curso (tiempo real)
  const [nowSecOfDay, setNowSecOfDay] = useState(() => {
    const now = getLimaNow();
    const parts = now.isoLima.slice(11, 19).split(":").map(Number);
    return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
  });

  // Marcación QR en Recepción (Modo Kiosco Auto-Detección por defecto)
  const [qrInput, setQrInput] = useState("");
  const qrInitializedRef = useRef(false);
  const [kioskManualMode, setKioskManualMode] = useState(false);
  const [action, setAction] = useState<
    "entrada" | "pausa_inicio" | "pausa_fin" | "salida" | "emergencia"
  >("entrada");
  const [breakReason, setBreakReason] = useState<BreakReason>("almuerzo");
  const [emergencyReason, setEmergencyReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [liveTimeStr, setLiveTimeStr] = useState(() => getLimaNow().isoLima.slice(11, 19));
  const [lastScanCard, setLastScanCard] = useState<{
    tone: "green" | "sky" | "rose";
    title: string;
    subtitle: string;
    time: string;
  } | null>(null);

  // Escáner Cámara (móvil + PC/monitor)
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Filtros de historial
  const [searchQuery, setSearchQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState("todas");
  const [statusFilter, setStatusFilter] = useState<
    "todos" | "en_turno" | "en_permiso" | "tardanza" | "horas_extra" | "emergencia"
  >("todos");

  // Nómina individual
  const [selectedSpecId, setSelectedSpecId] = useState("");
  const [showArchivedSpecs, setShowArchivedSpecs] = useState(false);

  // Fotocheck QR Modal
  const [badgeSpec, setBadgeSpec] = useState<SpecialistRecord | null>(null);
  const [badgeUrl, setBadgeUrl] = useState("");

  // Modal Ajuste Manual (Solo Admin)
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjId, setAdjId] = useState<string | undefined>(undefined);
  const [adjSpecId, setAdjSpecId] = useState("");
  const [adjDate, setAdjDate] = useState(() => getLimaNow().dateStr);
  const [adjCheckIn, setAdjCheckIn] = useState("09:00");
  const [adjCheckOut, setAdjCheckOut] = useState("");
  const [adjAbsenceMin, setAdjAbsenceMin] = useState("0");
  const [adjStatus, setAdjStatus] = useState<string>("auto");
  const [adjNotes, setAdjNotes] = useState("");
  const [adjSaving, setAdjSaving] = useState(false);

  // Modo de impresión: "badge" (80mm) vs "payroll" (A4 PDF)
  const [printMode, setPrintMode] = useState<"none" | "badge" | "payroll">("none");

  const activeSpecialists = useMemo(
    () => allSpecialists.filter((s) => s.is_active === 1),
    [allSpecialists]
  );

  const archivedSpecialists = useMemo(
    () => allSpecialists.filter((s) => s.is_active !== 1),
    [allSpecialists]
  );

  const uniqueAreas = useMemo(() => {
    const set = new Set<string>();
    for (const s of allSpecialists) {
      if (s.specialty) set.add(s.specialty);
    }
    return Array.from(set).sort();
  }, [allSpecialists]);

  // Reloj en vivo de Lima (1s) para el Kiosco QR y pausas en curso
  useEffect(() => {
    const id = setInterval(() => {
      const now = getLimaNow();
      const timeFull = now.isoLima.slice(11, 19);
      setLiveTimeStr(timeFull);
      const parts = timeFull.split(":").map(Number);
      setNowSecOfDay((parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const attRes = await fetch(`/api/attendance?period=${period}&date=${date}`, {
        cache: "no-store",
      });
      if (attRes.ok) {
        const a = (await attRes.json()) as {
          attendances: AttendanceRow[];
          range: { label: string };
          userRole: UserRole;
          allSpecialists: SpecialistRecord[];
          commissionsBySpecialist: Record<string, CommissionSummary>;
          adjustments: AdjustmentLogRow[];
        };
        setAttendances(a.attendances || []);
        setRangeLabel(a.range?.label || "");
        setUserRole(a.userRole || "recepcionista");
        setAllSpecialists(a.allSpecialists || []);
        setCommissionsBySpec(a.commissionsBySpecialist || {});
        setAdjustments(a.adjustments || []);

        const actives = (a.allSpecialists || []).filter((s) => s.is_active === 1);
        if (!qrInitializedRef.current && actives.length > 0) {
          qrInitializedRef.current = true;
          setQrInput(actives[0].qr_code);
        }
        setSelectedSpecId((prev) => prev || actives[0]?.id || a.allSpecialists?.[0]?.id || "");
      } else {
        const errData = (await attRes.json().catch(() => ({}))) as { error?: string };
        setFeedback({
          type: "err",
          text: errData.error || "No se pudo cargar la asistencia del período.",
        });
      }
    } finally {
      setLoading(false);
    }
  }, [period, date]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!badgeSpec) {
      setBadgeUrl("");
      return;
    }
    let active = true;
    const renderBadge = async () => {
      try {
        const url = await renderFullQrBadgeDataUrl({
          fullName: badgeSpec.full_name,
          specialty: badgeSpec.specialty,
          qrCode: badgeSpec.qr_code,
        });
        if (active) setBadgeUrl(url);
      } catch {
        // Ignorar fallo generando vista previa QR
      }
    };
    void renderBadge();
    return () => {
      active = false;
    };
  }, [badgeSpec]);

  const submitQrAction = useCallback(
    async (codeToUse: string) => {
      const trimmed = codeToUse.trim();
      if (!trimmed) {
        setFeedback({ type: "err", text: "Selecciona o escanea un código QR válido." });
        return;
      }
      const actionToSend = kioskManualMode ? action : "auto";
      setSubmitting(true);
      setFeedback(null);
      try {
        const res = await fetch("/api/attendance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            qrOrSpecialistId: trimmed,
            action: actionToSend,
            reason: actionToSend === "pausa_inicio" ? breakReason : undefined,
            notes: actionToSend === "emergencia" ? emergencyReason : undefined,
          }),
        });
        const data = (await res.json()) as { error?: string; result?: any };
        if (!res.ok) {
          const errMsg = data.error || "No se pudo registrar la marcación.";
          setFeedback({ type: "err", text: errMsg });
          setLastScanCard({
            tone: "rose",
            title: "No se pudo registrar",
            subtitle: errMsg,
            time: getLimaNow().timeStr,
          });
          return;
        }
        setEmergencyReason("");
        const resolved = String(data.result?.action || actionToSend);
        const specName = String(data.result?.specialistName || "Colaboradora");
        const timeMark = String(data.result?.time || getLimaNow().timeStr);

        let title = `${specName} · Marcación registrada`;
        let subtitle = `Acción: ${resolved.replace("_", " ").toUpperCase()}`;
        let tone: "green" | "sky" | "rose" = "green";

        if (resolved === "entrada") {
          title = `¡Bienvenida, ${specName.split(" ")[0]}!`;
          subtitle =
            Number(data.result?.tardyMinutes || 0) > 0
              ? `Entrada registrada (${formatDurationExtended(Number(data.result.tardyMinutes))} tardanza)`
              : "Entrada registrada puntual";
          tone = "green";
        } else if (resolved === "pausa_inicio") {
          const rLabel = BREAK_REASON_LABELS[String(data.result?.reason || "almuerzo")] || "Permiso";
          title = `${specName.split(" ")[0]} · ${rLabel} iniciado`;
          subtitle = "Vuelve a escanear tu QR al regresar";
          tone = "sky";
        } else if (resolved === "pausa_fin") {
          title = `¡De vuelta, ${specName.split(" ")[0]}!`;
          subtitle = `Permiso cerrado (${formatDurationExtended(Number(data.result?.breakMinutes || 0))})`;
          tone = "sky";
        } else if (resolved === "salida") {
          title = `¡Hasta mañana, ${specName.split(" ")[0]}!`;
          subtitle = "Salida definitiva registrada";
          tone = "green";
        } else if (resolved === "emergencia") {
          title = `${specName.split(" ")[0]} · Salida de Emergencia`;
          subtitle = "Registrada con motivo en historial";
          tone = "rose";
        }

        setLastScanCard({ tone, title, subtitle, time: timeMark });
        setFeedback({
          type: "ok",
          text: `${specName}: ${resolved.replace("_", " ").toUpperCase()} registrada a las ${timeMark}.`,
        });
        void loadData();
      } finally {
        setSubmitting(false);
      }
    },
    [kioskManualMode, action, breakReason, emergencyReason, loadData]
  );

  // Estado en vivo de hoy por especialista para las tarjetas de Equipo Activo
  const todayStr = getLimaNow().dateStr;
  const todayStatusBySpec = useMemo(() => {
    const map = new Map<string, AttendanceRow>();
    for (const a of attendances) {
      if (a.work_date === todayStr) {
        map.set(a.specialist_id, a);
      }
    }
    return map;
  }, [attendances, todayStr]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  }, []);

  useEffect(() => {
    if (!cameraOn) return;
    let rafId = 0;
    let cancelled = false;

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Sin API de cámara");
        }
        const [{ default: jsQR }] = await Promise.all([import("jsqr")]);
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: cameraFacing } },
          });
        } catch {
          // Fallback automático para webcams de PC / monitor
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const scan = () => {
          if (cancelled || !videoRef.current || !canvasRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v.readyState === v.HAVE_ENOUGH_DATA) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext("2d");
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height);
              if (decoded?.data) {
                setQrInput(decoded.data);
                stopCamera();
                void submitQrAction(decoded.data);
                return;
              }
            }
          }
          rafId = requestAnimationFrame(scan);
        };
        rafId = requestAnimationFrame(scan);
      } catch {
        setFeedback({
          type: "err",
          text: "No se pudo acceder a la cámara (revisa permisos HTTPS/navegador). Puedes usar lector USB o selección manual.",
        });
        setCameraOn(false);
      }
    };
    void start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [cameraOn, cameraFacing, stopCamera, submitQrAction]);

  // KPIs ejecutivos del período
  const kpis = useMemo(() => {
    const activeNow = attendances.filter((a) => !a.check_out).length;
    const onPauseNow = attendances.filter((a) => a.status === "en_permiso").length;
    const tardyCount = attendances.filter((a) => Number(a.tardy_minutes || 0) > 0).length;
    const totalTardyMin = attendances.reduce((acc, a) => acc + Number(a.tardy_minutes || 0), 0);
    const totalAbsenceMin = attendances.reduce((acc, a) => acc + Number(a.absence_minutes || 0), 0);
    const totalOwedMin = attendances.reduce((acc, a) => acc + Number(a.owed_minutes || 0), 0);
    const totalOvertimeMin = attendances.reduce(
      (acc, a) => acc + Number(a.overtime_minutes || 0),
      0
    );
    return {
      totalRecords: attendances.length,
      activeNow,
      onPauseNow,
      tardyCount,
      totalTardyMin,
      totalAbsenceMin,
      totalOwedMin,
      totalOvertimeMin,
    };
  }, [attendances]);

  // Lista filtrada para Historial
  const filteredAttendances = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return attendances.filter((a) => {
      if (areaFilter !== "todas" && a.specialty !== areaFilter) return false;
      if (statusFilter === "en_turno" && a.check_out) return false;
      if (statusFilter === "en_permiso" && a.status !== "en_permiso") return false;
      if (statusFilter === "tardanza" && Number(a.tardy_minutes || 0) <= 0) return false;
      if (statusFilter === "horas_extra" && Number(a.overtime_minutes || 0) <= 0) return false;
      if (statusFilter === "emergencia" && a.status !== "salida_emergencia") return false;
      if (q) {
        const hay = `${a.specialist_name} ${a.specialty} ${a.work_date} ${a.exit_reason || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [attendances, areaFilter, statusFilter, searchQuery]);

  // Nómina individual de la especialista seleccionada
  const selectedSpecialist = useMemo(
    () => allSpecialists.find((s) => s.id === selectedSpecId) || null,
    [allSpecialists, selectedSpecId]
  );

  const payrollData = useMemo(() => {
    const rows = attendances
      .filter((a) => a.specialist_id === selectedSpecId)
      .sort((a, b) => a.work_date.localeCompare(b.work_date));

    const daysWorked = rows.length;
    const netWorkedMin = rows.reduce((acc, r) => acc + computeNetWorkedMinutes(r), 0);
    const overtimeMin = rows.reduce((acc, r) => acc + Number(r.overtime_minutes || 0), 0);
    const absenceMin = rows.reduce((acc, r) => acc + Number(r.absence_minutes || 0), 0);
    const tardyDays = rows.filter((r) => Number(r.tardy_minutes || 0) > 0).length;
    const tardyMin = rows.reduce((acc, r) => acc + Number(r.tardy_minutes || 0), 0);
    const owedMin = rows.reduce((acc, r) => acc + Number(r.owed_minutes || 0), 0);
    const emergencyCount = rows.filter((r) => r.status === "salida_emergencia").length;
    const commission = commissionsBySpec[selectedSpecId] || {
      servicesCount: 0,
      commissionCents: 0,
      revenueCents: 0,
    };

    return {
      rows,
      daysWorked,
      netWorkedMin,
      overtimeMin,
      absenceMin,
      tardyDays,
      tardyMin,
      owedMin,
      emergencyCount,
      commission,
    };
  }, [attendances, selectedSpecId, commissionsBySpec]);

  const openNewAdjustment = () => {
    setAdjId(undefined);
    setAdjSpecId(activeSpecialists[0]?.id || allSpecialists[0]?.id || "");
    setAdjDate(date);
    setAdjCheckIn("09:00");
    setAdjCheckOut("18:00");
    setAdjAbsenceMin("0");
    setAdjStatus("auto");
    setAdjNotes("");
    setAdjustModalOpen(true);
  };

  const openEditAdjustment = (row: AttendanceRow) => {
    setAdjId(row.id);
    setAdjSpecId(row.specialist_id);
    setAdjDate(row.work_date);
    setAdjCheckIn(row.check_in || "09:00");
    setAdjCheckOut(row.check_out || "");
    setAdjAbsenceMin(String(row.absence_minutes || 0));
    setAdjStatus(row.status || "auto");
    setAdjNotes(row.exit_reason || "");
    setAdjustModalOpen(true);
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adjNotes.trim().length < 3) {
      setFeedback({ type: "err", text: "Ingresa una observación obligatoria (mín. 3 caracteres)." });
      return;
    }
    setAdjSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/attendance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attendanceId: adjId,
          specialistId: adjSpecId,
          workDate: adjDate,
          checkIn: adjCheckIn,
          checkOut: adjCheckOut.trim() || null,
          absenceMinutes: Math.max(0, Math.round(Number(adjAbsenceMin || 0))),
          statusOverride: adjStatus === "auto" ? undefined : adjStatus,
          notes: adjNotes.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string; result?: any };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "No se pudo guardar el ajuste manual." });
        return;
      }
      setAdjustModalOpen(false);
      setFeedback({
        type: "ok",
        text: `Ajuste manual aplicado para ${data.result.specialistName} (${data.result.workDate}) y guardado en auditoría.`,
      });
      void loadData();
    } finally {
      setAdjSaving(false);
    }
  };

  const handleToggleSpecialist = async (spec: SpecialistRecord) => {
    const nextActive = spec.is_active !== 1;
    const msg = nextActive
      ? `¿Reactivar a ${spec.full_name} en agenda y marcación QR?`
      : `¿Archivar a ${spec.full_name}? Dejará de aparecer en agenda/marcación activa pero se conservará 100% su historial de nómina y comisiones.`;
    if (!window.confirm(msg)) return;

    setFeedback(null);
    const res = await fetch("/api/catalogs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "toggle_specialist",
        specialistId: spec.id,
        isActive: nextActive,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "No se pudo actualizar la especialista." });
      return;
    }
    setFeedback({
      type: "ok",
      text: nextActive
        ? `${spec.full_name} reactivada correctamente.`
        : `${spec.full_name} archivada (su historial de nómina se mantiene intacto).`,
    });
    void loadData();
  };

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    } catch {
      setFeedback({ type: "err", text: "No se pudo copiar al portapapeles." });
    }
  };

  const handleCopyGeneralWhatsapp = () => {
    const bySpec = new Map<
      string,
      { name: string; area: string; days: number; net: number; tardy: number; abs: number; owed: number; ot: number }
    >();
    for (const a of attendances) {
      const cur = bySpec.get(a.specialist_id) || {
        name: a.specialist_name,
        area: a.specialty,
        days: 0,
        net: 0,
        tardy: 0,
        abs: 0,
        owed: 0,
        ot: 0,
      };
      cur.days += 1;
      cur.net += computeNetWorkedMinutes(a);
      cur.tardy += Number(a.tardy_minutes || 0);
      cur.abs += Number(a.absence_minutes || 0);
      cur.owed += Number(a.owed_minutes || 0);
      cur.ot += Number(a.overtime_minutes || 0);
      bySpec.set(a.specialist_id, cur);
    }

    const lines = [
      `📋 *REPORTE DE ASISTENCIA — BEL BROWS*`,
      `📅 Período: ${rangeLabel || date}`,
      ``,
    ];
    if (bySpec.size === 0) {
      lines.push("Sin marcaciones registradas en este período.");
    } else {
      for (const item of bySpec.values()) {
        lines.push(
          `• *${item.name}* (${item.area}) — ${item.days}d | Neta: ${formatDurationExtended(item.net)} | Tardanza: ${formatDurationExtended(item.tardy)} | Permisos: ${formatDurationExtended(item.abs)} | H. Extra: ${formatDurationExtended(item.ot)}`
        );
      }
    }
    void copyText("general", lines.join("\n"));
  };

  const handleCopyPayrollWhatsapp = () => {
    if (!selectedSpecialist) return;
    const lines = [
      `💼 *PLANILLA DE ASISTENCIA Y NÓMINA — BEL BROWS*`,
      `👩🏻 Colaboradora: *${selectedSpecialist.full_name}* (${selectedSpecialist.specialty})`,
      `📅 Período: ${rangeLabel || date}`,
      `────────────────────`,
      `• Días laborados: ${payrollData.daysWorked}`,
      `• Jornada trabajada neta: ${formatDurationExtended(payrollData.netWorkedMin)}`,
      `• Horas extra: ${formatDurationExtended(payrollData.overtimeMin)}`,
      `• Tiempo de permisos: ${formatDurationExtended(payrollData.absenceMin)}`,
      `• Días de tardanza: ${payrollData.tardyDays} (${formatDurationExtended(payrollData.tardyMin)})`,
      `• Tiempo adeudado: ${formatDurationExtended(payrollData.owedMin)}`,
      `• Comisiones servicios (${payrollData.commission.servicesCount}): ${formatSoles(payrollData.commission.commissionCents)}`,
    ];
    void copyText("payroll", lines.join("\n"));
  };

  const handlePrintBadge = () => {
    setPrintMode("badge");
    setTimeout(() => {
      window.print();
      setPrintMode("none");
    }, 80);
  };

  const handlePrintPayrollPdf = () => {
    setPrintMode("payroll");
    setTimeout(() => {
      window.print();
      setPrintMode("none");
    }, 100);
  };

  return (
    <div className="space-y-6">
      {/* Header + Períodos */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="eyebrow mb-1.5">Equipo y Nómina</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal text-ink tracking-tight">
            Asistencia QR y Planilla
          </h1>
          <p className="text-xs text-sub mt-1">
            Escáner móvil/PC sin login de trabajadoras · Período:{" "}
            <strong className="text-plum-soft">{rangeLabel || date}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdminRole(userRole) ? (
            <div className="inline-flex rounded-full p-1 bg-[#fffdfb]/90 border border-[#c9b496] shadow-soft">
              {(["diario", "quincenal", "mensual", "anual"] as PeriodType[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-3 py-1 rounded-full text-xs font-medium capitalize transition cursor-pointer ${
                    period === p
                      ? "bg-plum text-paper shadow-xs"
                      : "text-body hover:text-plum"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          ) : (
            <span className="px-3 py-1.5 rounded-full bg-plum/10 border border-plum/25 text-xs font-medium text-plum">
              Turno Diario
            </span>
          )}
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-3 py-1.5 rounded-full bg-[#fffdfb]/90 border border-[#c9b496] text-xs text-ink"
          />
          <button
            type="button"
            onClick={() => void loadData()}
            title="Actualizar datos"
            className="p-2 rounded-full bg-[#fffdfb]/90 border border-[#c9b496] text-plum hover:bg-paper cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Pestañas del módulo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-2xl bg-[#fffdfb]/90 border border-[#c9b496] shadow-soft">
          <button
            type="button"
            onClick={() => setActiveTab("marcacion")}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "marcacion"
                ? "bg-plum text-paper"
                : "text-body hover:bg-paper"
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            Marcación e Historial
          </button>
          {isAdminRole(userRole) && (
            <button
              type="button"
              onClick={() => setActiveTab("nomina")}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "nomina"
                  ? "bg-plum text-paper"
                  : "text-body hover:bg-paper"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Nómina Individual y PDF
            </button>
          )}
          {isAdminRole(userRole) && (
            <button
              type="button"
              onClick={() => setActiveTab("ajustes")}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "ajustes"
                  ? "bg-plum text-paper"
                  : "text-body hover:bg-paper"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Historial de Ajustes ({adjustments.length})
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCopyGeneralWhatsapp}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium flex items-center gap-1.5 shadow-soft cursor-pointer"
          >
            {copiedId === "general" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedId === "general" ? "Copiado" : "Copiar Reporte WhatsApp"}
          </button>
          {isAdminRole(userRole) && (
            <button
              type="button"
              onClick={openNewAdjustment}
              className="px-3.5 py-2 rounded-xl bg-plum hover:bg-plum-soft text-paper text-xs font-medium flex items-center gap-1.5 shadow-soft cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajuste Manual
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex justify-between items-center ${
            feedback.type === "ok"
              ? "bg-emerald-50 border-emerald-500/40 text-emerald-800"
              : "bg-rose-50 border-rose-500/40 text-rose-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Franja Ejecutiva de 4 KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[16px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-4 h-full">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-sub">
              Marcaciones / En Turno
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-display text-2xl sm:text-3xl text-[#15803d] tabular-nums">
                {kpis.totalRecords}
              </span>
              <span className="text-[11px] font-medium text-emerald-700">
                {kpis.activeNow} en turno
              </span>
            </div>
            <div className="mt-1 text-[11px] text-sub">
              {kpis.onPauseNow > 0
                ? `${kpis.onPauseNow} en pausa activa ahora`
                : `${activeSpecialists.length} especialistas activas`}
            </div>
          </div>
        </div>

        <div className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[16px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-4 h-full">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-sub">
              Tardanzas del Período
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-display text-2xl sm:text-3xl text-amber-700 tabular-nums">
                {formatDurationExtended(kpis.totalTardyMin)}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-sub">
              {kpis.tardyCount} {kpis.tardyCount === 1 ? "llegada tarde" : "llegadas tarde"}
            </div>
          </div>
        </div>

        <div className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[16px] border border-[#ddd0bc] bg-red-50/40 p-4 h-full">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-red-700">
              Permisos y Adeudado
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-display text-2xl sm:text-3xl text-[#dc2626] tabular-nums">
                {formatDurationExtended(kpis.totalOwedMin)}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-sub">
              Permisos/pausas: <strong className="text-ink">{formatDurationExtended(kpis.totalAbsenceMin)}</strong>
            </div>
          </div>
        </div>

        <div className="p-[4px] rounded-[20px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[16px] border border-[#ddd0bc] bg-emerald-50/35 p-4 h-full">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-800">
              Horas Extra Acumuladas
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-display text-2xl sm:text-3xl text-[#15803d] tabular-nums">
                {formatDurationExtended(kpis.totalOvertimeMin)}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-sub">Remunerables en nómina</div>
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: MARCACIÓN QR E HISTORIAL                                      */}
      {/* ==================================================================== */}
      {activeTab === "marcacion" && (
        <div className="space-y-5">
          {/* Bloque 1: Kiosco QR Inteligente (Auto-Detección 1 Escaneo) */}
          <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
            <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5dac9] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-plum/10 text-plum flex items-center justify-center">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink">
                      Kiosco QR Inteligente — 1 Solo Escaneo
                    </h2>
                    <p className="text-[11px] text-sub">
                      Detecta automáticamente Entrada, Almuerzo, Regreso o Salida según estado y horario
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setKioskManualMode((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition cursor-pointer ${
                      kioskManualMode
                        ? "bg-amber-50 border-amber-300 text-amber-800"
                        : "bg-paper border-line text-sub hover:text-plum hover:border-plum"
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    {kioskManualMode ? "Volver a Automático" : "Permiso especial / Emergencia"}
                  </button>
                  {cameraOn && (
                    <button
                      type="button"
                      onClick={() =>
                        setCameraFacing((prev) => (prev === "environment" ? "user" : "environment"))
                      }
                      title="Cambiar cámara (trasera/frontal)"
                      className="px-3 py-1.5 rounded-xl bg-paper border border-line text-xs text-body hover:border-plum cursor-pointer"
                    >
                      Cambiar cámara
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCameraOn((prev) => !prev)}
                    className={`px-4 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      cameraOn
                        ? "bg-rose-600 text-white"
                        : "bg-plum text-paper hover:bg-plum-soft"
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    {cameraOn ? "Cerrar cámara" : "Activar Cámara QR"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                {/* Izquierda: Reloj Lima + Visor Cámara + Escáner USB / Selector */}
                <div className="lg:col-span-6 space-y-3 text-xs">
                  {cameraOn ? (
                    <div className="relative rounded-2xl overflow-hidden bg-black border border-line">
                      <video ref={videoRef} className="w-full h-56 object-cover" muted playsInline />
                      <canvas ref={canvasRef} className="hidden" />
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                        <div className="w-40 h-40 border-2 border-emerald-400/90 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.34)]" />
                      </div>
                      <div className="absolute bottom-2.5 left-3 right-3 text-center text-[11px] text-white/95 bg-black/55 rounded-xl py-1.5">
                        Muestra tu QR frente a la cámara — se registrará automáticamente
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-gradient-to-br from-[#faf5ee] to-[#f4ece2] border border-[#e3d5c3] p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-sub">
                          Hora Oficial · Lima, Perú
                        </div>
                        <div className="font-display text-3xl sm:text-4xl text-ink tabular-nums mt-0.5">
                          {liveTimeStr}
                        </div>
                        <div className="text-[11px] text-plum-soft mt-0.5">{todayStr}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCameraOn(true)}
                        className="px-4 py-3 rounded-2xl bg-plum hover:bg-plum-soft text-paper text-xs font-medium flex flex-col items-center gap-1 shadow-soft cursor-pointer shrink-0"
                      >
                        <Camera className="w-5 h-5" />
                        <span>Escanear QR</span>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] text-sub block mb-1 font-medium">
                        Marcación rápida por nombre
                      </label>
                      <select
                        value={qrInput}
                        onChange={(e) => setQrInput(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl bg-paper border border-line text-ink font-medium"
                      >
                        {activeSpecialists.length === 0 ? (
                          <option value="">Sin colaboradoras activas</option>
                        ) : (
                          activeSpecialists.map((sp) => (
                            <option key={sp.id} value={sp.qr_code}>
                              {sp.full_name}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] text-sub block mb-1 font-medium">
                        Lector USB (escanea + Enter)
                      </label>
                      <input
                        type="text"
                        value={qrInput}
                        onChange={(e) => setQrInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void submitQrAction(qrInput);
                          }
                        }}
                        placeholder="Listo para lector QR USB..."
                        className="w-full px-3 py-2.5 rounded-xl bg-paper border border-line font-mono text-plum-soft"
                      />
                    </div>
                  </div>
                </div>

                {/* Derecha: Estado Auto-Detección / Confirmación en Vivo o Modo Manual */}
                <div className="lg:col-span-6 flex flex-col justify-between gap-3 text-xs">
                  {!kioskManualMode ? (
                    <>
                      {lastScanCard ? (
                        <div
                          className={`rounded-2xl p-4 border transition-all ${
                            lastScanCard.tone === "green"
                              ? "bg-emerald-50/85 border-emerald-300 text-emerald-900"
                              : lastScanCard.tone === "sky"
                                ? "bg-sky-50/85 border-sky-300 text-sky-900"
                                : "bg-rose-50/85 border-rose-300 text-rose-900"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.2em] opacity-75">
                              Última marcación
                            </span>
                            <span className="font-mono font-semibold text-xs">
                              {lastScanCard.time}
                            </span>
                          </div>
                          <div className="font-display text-2xl mt-1">{lastScanCard.title}</div>
                          <div className="text-xs opacity-85 mt-0.5">{lastScanCard.subtitle}</div>
                        </div>
                      ) : (
                        <div className="rounded-2xl p-4 bg-paper border border-dashed border-[#d8c7b0] space-y-2.5">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-plum">
                            Flujo Automático Inteligente
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                            <div className="p-2 rounded-xl bg-[#fffdfb] border border-line text-center">
                              <div className="font-semibold text-[#15803d]">1. Entrada</div>
                              <div className="text-[10px] text-sub">1er escaneo</div>
                            </div>
                            <div className="p-2 rounded-xl bg-[#fffdfb] border border-line text-center">
                              <div className="font-semibold text-sky-700">2. Almuerzo</div>
                              <div className="text-[10px] text-sub">12:00 – 15:30</div>
                            </div>
                            <div className="p-2 rounded-xl bg-[#fffdfb] border border-line text-center">
                              <div className="font-semibold text-sky-700">3. Regreso</div>
                              <div className="text-[10px] text-sub">Cierra pausa</div>
                            </div>
                            <div className="p-2 rounded-xl bg-[#fffdfb] border border-line text-center">
                              <div className="font-semibold text-plum">4. Salida</div>
                              <div className="text-[10px] text-sub">Fin de turno</div>
                            </div>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void submitQrAction(qrInput)}
                        className="w-full py-3.5 rounded-2xl bg-[#15803d] hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm tracking-wide shadow-soft flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4" />
                        {submitting
                          ? "Procesando marcación..."
                          : "Marcar Asistencia Automática Ahora"}
                      </button>
                    </>
                  ) : (
                    <div className="space-y-3 rounded-2xl p-4 bg-amber-50/40 border border-amber-200/80">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-900">
                        Modo Manual (Permisos especiales / Emergencia)
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {(
                          [
                            { id: "entrada", label: "Entrada" },
                            { id: "salida", label: "Salida Definitiva" },
                            { id: "pausa_inicio", label: "Iniciar Permiso" },
                            { id: "pausa_fin", label: "Fin de Permiso" },
                            { id: "emergencia", label: "Salida de Emergencia" },
                          ] as const
                        ).map((btn) => (
                          <button
                            key={btn.id}
                            type="button"
                            onClick={() => setAction(btn.id)}
                            className={`py-2 px-2.5 rounded-xl font-medium transition cursor-pointer ${
                              btn.id === "emergencia" ? "col-span-2" : ""
                            } ${
                              action === btn.id
                                ? btn.id === "emergencia"
                                  ? "bg-rose-600 text-white"
                                  : btn.id === "entrada"
                                    ? "bg-[#15803d] text-white"
                                    : "bg-plum text-paper"
                                : btn.id === "emergencia"
                                  ? "bg-rose-50 border border-rose-200 text-rose-700"
                                  : "bg-[#fffdfb] border border-line text-body"
                            }`}
                          >
                            {btn.label}
                          </button>
                        ))}
                      </div>

                      {action === "pausa_inicio" && (
                        <select
                          value={breakReason}
                          onChange={(e) => setBreakReason(e.target.value as BreakReason)}
                          className="w-full px-3 py-2 rounded-xl bg-[#fffdfb] border border-line text-xs text-ink"
                        >
                          <option value="almuerzo">Motivo: Almuerzo</option>
                          <option value="medico">Motivo: Médico</option>
                          <option value="personal">Motivo: Personal</option>
                          <option value="familiar">Motivo: Familiar</option>
                          <option value="otros">Motivo: Otros</option>
                        </select>
                      )}

                      {action === "emergencia" && (
                        <input
                          type="text"
                          value={emergencyReason}
                          onChange={(e) => setEmergencyReason(e.target.value)}
                          placeholder="Motivo obligatorio de salida de emergencia..."
                          className="w-full px-3 py-2 rounded-xl bg-[#fffdfb] border border-rose-300 text-xs text-ink"
                        />
                      )}

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void submitQrAction(qrInput)}
                        className="w-full py-2.5 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-60 text-paper font-semibold text-xs cursor-pointer"
                      >
                        {submitting ? "Registrando..." : "Registrar Acción Manual"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Bloque 2: Historial de Asistencia a TODO LO ANCHO (Sin scroll horizontal en desktop) */}
          <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
            <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                  <Clock className="w-4 h-4 text-plum" />
                  Historial de Asistencia ({filteredAttendances.length})
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-sub absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar colaboradora..."
                      className="pl-8 pr-3 py-1.5 rounded-xl bg-paper border border-line text-xs text-ink w-48"
                    />
                  </div>
                  <select
                    value={areaFilter}
                    onChange={(e) => setAreaFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-paper border border-line text-xs text-ink"
                  >
                    <option value="todas">Todas las áreas</option>
                    {uniqueAreas.map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Píldoras de filtro de estado */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "todos", label: "Todos" },
                    { id: "en_turno", label: "En turno" },
                    { id: "en_permiso", label: "En permiso" },
                    { id: "tardanza", label: "Tardanzas" },
                    { id: "horas_extra", label: "Con H. Extra" },
                    { id: "emergencia", label: "Emergencias" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id)}
                    className={`px-3 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                      statusFilter === pill.id
                        ? "bg-plum text-paper"
                        : "bg-paper border border-line text-body hover:border-plum/50"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto lg:overflow-x-visible">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line text-sub">
                      <th className="py-2.5 pr-2">Fecha</th>
                      <th className="py-2.5 px-2">Especialista / Área</th>
                      <th className="py-2.5 px-2">Estado</th>
                      <th className="py-2.5 px-2">Horario</th>
                      <th className="py-2.5 px-2 text-right">Jornada Neta</th>
                      <th className="py-2.5 px-2 text-right">Tardanza</th>
                      <th className="py-2.5 px-2 text-right">Permisos</th>
                      <th className="py-2.5 px-2 text-right text-red-700">Adeudado</th>
                      <th className="py-2.5 px-2 text-right text-emerald-700">H. Extra</th>
                      {isAdminRole(userRole) && (
                        <th className="py-2.5 pl-2 text-right">Editar</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredAttendances.length === 0 ? (
                      <tr>
                        <td colSpan={isAdminRole(userRole) ? 10 : 9} className="py-12 text-center">
                          <div className="flex flex-col items-center justify-center gap-2">
                            <Clock className="w-6 h-6 text-sub" />
                            <div className="text-sm font-medium text-ink">
                              Sin marcaciones registradas en este período
                            </div>
                            <p className="text-xs text-sub">
                              Usa el panel superior de Marcación QR o cambia el período / filtros.
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredAttendances.map((a) => {
                        const st = STATUS_META[a.status] ?? {
                          label: a.status,
                          cls: "bg-line text-body",
                        };
                        const netMin = computeNetWorkedMinutes(a);
                        const openBreak = a.breaks?.find((b) => !b.end_time);

                        return (
                          <tr key={a.id} className="hover:bg-paper/70 transition-colors align-top">
                            <td className="py-3 pr-2 text-sub tabular-nums whitespace-nowrap">
                              {a.work_date}
                            </td>
                            <td className="py-3 px-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedSpecId(a.specialist_id);
                                  setActiveTab("nomina");
                                }}
                                className="font-semibold text-ink hover:text-plum text-left cursor-pointer"
                                title="Ver nómina individual"
                              >
                                {a.specialist_name}
                              </button>
                              <div className="text-[11px] text-sub">{a.specialty}</div>
                              {a.breaks && a.breaks.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {a.breaks.map((br) => (
                                    <span
                                      key={br.id}
                                      className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] text-sky-800"
                                    >
                                      {BREAK_REASON_LABELS[br.reason] || br.reason}{" "}
                                      {br.end_time
                                        ? formatDurationExtended(Number(br.duration_minutes || 0))
                                        : `en curso (${formatLivePauseElapsed(br.start_time, nowSecOfDay)})`}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-2">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-medium inline-block ${st.cls}`}
                              >
                                {st.label}
                              </span>
                              {openBreak && (
                                <div className="text-[10px] font-mono text-sky-700 mt-0.5">
                                  ⏱ {formatLivePauseElapsed(openBreak.start_time, nowSecOfDay)}
                                </div>
                              )}
                              {a.exit_reason && (
                                <div
                                  className="text-[10px] text-rose-700 flex items-center gap-1 mt-0.5 max-w-[180px] truncate"
                                  title={a.exit_reason}
                                >
                                  <ShieldAlert className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{a.exit_reason}</span>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-2 font-mono text-body-strong tabular-nums whitespace-nowrap">
                              {a.check_in} — {a.check_out || "En turno"}
                            </td>
                            <td className="py-3 px-2 text-right font-medium text-ink tabular-nums whitespace-nowrap">
                              {a.check_out ? formatDurationExtended(netMin) : "—"}
                            </td>
                            <td className="py-3 px-2 text-right text-amber-700 tabular-nums whitespace-nowrap">
                              {formatDurationExtended(a.tardy_minutes)}
                            </td>
                            <td className="py-3 px-2 text-right text-sky-700 tabular-nums whitespace-nowrap">
                              {formatDurationExtended(a.absence_minutes)}
                            </td>
                            <td className="py-3 px-2 text-right text-[#dc2626] font-medium tabular-nums whitespace-nowrap">
                              {formatDurationExtended(a.owed_minutes)}
                            </td>
                            <td className="py-3 px-2 text-right font-semibold text-[#15803d] tabular-nums whitespace-nowrap">
                              {formatDurationExtended(a.overtime_minutes)}
                            </td>
                            {isAdminRole(userRole) && (
                              <td className="py-3 pl-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => openEditAdjustment(a)}
                                  title="Ajustar manualmente"
                                  className="p-1.5 rounded-lg bg-paper border border-line text-sub hover:text-plum hover:border-plum cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Bloque 3: Tarjetas Modernas de Equipo Activo y Credenciales QR */}
          <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
            <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-plum" />
                    Equipo Activo y Credenciales QR ({activeSpecialists.length})
                  </h2>
                  <p className="text-[11px] text-sub mt-0.5">
                    Estado en vivo del día · Descarga o imprime el fotocheck QR de cada colaboradora
                  </p>
                </div>
                {isAdminRole(userRole) && archivedSpecialists.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowArchivedSpecs((v) => !v)}
                    className="text-xs text-plum underline cursor-pointer"
                  >
                    {showArchivedSpecs
                      ? "Ocultar archivadas"
                      : `Ver archivadas (${archivedSpecialists.length})`}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                {activeSpecialists.map((sp) => {
                  const todayAtt = todayStatusBySpec.get(sp.id);
                  const liveState = !todayAtt
                    ? {
                        label: "Sin marcar hoy",
                        dot: "bg-stone-300",
                        badge: "bg-stone-100 text-stone-600",
                      }
                    : todayAtt.check_out
                      ? {
                          label: `Cerró · ${todayAtt.check_out}`,
                          dot: "bg-plum",
                          badge: "bg-purple-50 text-plum",
                        }
                      : todayAtt.status === "en_permiso"
                        ? {
                            label: "En permiso",
                            dot: "bg-sky-500 animate-pulse",
                            badge: "bg-sky-50 text-sky-700",
                          }
                        : {
                            label: `En turno · ${todayAtt.check_in}`,
                            dot: "bg-emerald-500 animate-pulse",
                            badge: "bg-emerald-50 text-emerald-700",
                          };

                  return (
                    <div
                      key={sp.id}
                      className="rounded-2xl bg-gradient-to-b from-[#fffdfb] to-[#faf4ec] border border-[#e3d5c3] p-4 flex flex-col justify-between gap-3.5 shadow-xs hover:border-[#c9b496] transition-all"
                    >
                      {/* Cabecera: Avatar + Estado en vivo + Archivar discreto */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-plum to-[#7a4b68] text-paper font-display text-sm flex items-center justify-center shrink-0 shadow-xs">
                            {getInitials(sp.full_name)}
                          </div>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-medium whitespace-nowrap ${liveState.badge}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${liveState.dot}`} />
                            {liveState.label}
                          </span>
                        </div>
                        {isAdminRole(userRole) && (
                          <button
                            type="button"
                            onClick={() => void handleToggleSpecialist(sp)}
                            title="Archivar especialista (conserva historial)"
                            className="p-1.5 rounded-lg text-sub/70 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Cuerpo: Nombre completo sin encimamientos + Área */}
                      <div className="space-y-1">
                        <div className="font-semibold text-sm text-ink leading-snug break-words">
                          {sp.full_name}
                        </div>
                        <div>
                          <span className="inline-block px-2 py-0.5 rounded-md bg-[#f2e8dc] text-[#6d4c3d] text-[10px] font-medium">
                            {sp.specialty}
                          </span>
                        </div>
                      </div>

                      {/* Pie: acciones limpias por rol */}
                      <div className={`grid ${isAdminRole(userRole) ? "grid-cols-2" : "grid-cols-1"} gap-2 pt-2 border-t border-[#ece0d1]`}>
                        <button
                          type="button"
                          onClick={() => setBadgeSpec(sp)}
                          className="py-1.5 px-2.5 rounded-xl bg-plum text-paper hover:bg-plum-soft text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          Fotocheck QR
                        </button>
                        {isAdminRole(userRole) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSpecId(sp.id);
                              setActiveTab("nomina");
                            }}
                            className="py-1.5 px-2.5 rounded-xl bg-[#fffdfb] border border-[#d8c7b0] text-ink hover:border-plum hover:text-plum text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Nómina
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {showArchivedSpecs &&
                  archivedSpecialists.map((sp) => (
                    <div
                      key={sp.id}
                      className="rounded-2xl bg-stone-100/80 border border-dashed border-line p-4 flex flex-col justify-between gap-3 text-xs opacity-85"
                    >
                      <div>
                        <div className="font-medium text-sub leading-snug">
                          {sp.full_name}
                        </div>
                        <div className="text-[11px] text-sub mt-0.5">{sp.specialty} · Archivada</div>
                      </div>
                      {isAdminRole(userRole) && (
                        <button
                          type="button"
                          onClick={() => void handleToggleSpecialist(sp)}
                          className="w-full py-1.5 rounded-xl bg-emerald-50 border border-emerald-300 text-[11px] text-emerald-800 font-medium flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reactivar colaboradora
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: NÓMINA INDIVIDUAL Y PLANILLA PDF                              */}
      {/* ==================================================================== */}
      {activeTab === "nomina" && isAdminRole(userRole) && (
        <div className="space-y-4">
          {/* Selector de colaboradora y acciones */}
          <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
            <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 text-xs font-medium text-ink">
                  <UserCheck className="w-4 h-4 text-plum" />
                  <span>Colaboradora:</span>
                </div>
                <select
                  value={selectedSpecId}
                  onChange={(e) => setSelectedSpecId(e.target.value)}
                  className="px-3.5 py-2 rounded-xl bg-paper border border-line text-xs font-medium text-ink min-w-[230px]"
                >
                  {allSpecialists.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.full_name} — {sp.specialty}
                      {sp.is_active !== 1 ? " (Archivada)" : ""}
                    </option>
                  ))}
                </select>
                {selectedSpecialist && (
                  <button
                    type="button"
                    onClick={() => setBadgeSpec(selectedSpecialist)}
                    className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-plum hover:border-plum flex items-center gap-1.5 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Ver QR
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyPayrollWhatsapp}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedId === "payroll" ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === "payroll" ? "Copiado" : "Copiar WhatsApp"}
                </button>
                <button
                  type="button"
                  onClick={handlePrintPayrollPdf}
                  className="px-4 py-2 rounded-xl bg-plum hover:bg-plum-soft text-paper text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir / Guardar PDF
                </button>
              </div>
            </div>
          </div>

          {/* Área imprimible de Planilla PDF A4 */}
          <div
            id={printMode === "payroll" ? "payroll-pdf-print-area" : undefined}
            className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft"
          >
            <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb] p-6 space-y-5">
              {/* Cabecera oficial de Planilla */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-line pb-4">
                <div className="flex items-center gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/belbrows-logo.jpg"
                    alt="Bel Brows Centro Estética"
                    className="w-20 h-auto object-contain rounded-lg"
                  />
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-sub">
                      Bel Brows Centro Estética · Planilla Individual
                    </div>
                    <h2 className="font-display text-2xl text-ink">
                      {selectedSpecialist?.full_name || "Selecciona una colaboradora"}
                    </h2>
                    <div className="text-xs text-sub">
                      Área: <strong className="text-ink">{selectedSpecialist?.specialty || "—"}</strong>{" "}
                      · Código QR:{" "}
                      <span className="font-mono text-plum-soft">{selectedSpecialist?.qr_code || "—"}</span>
                    </div>
                  </div>
                </div>
                <div className="text-left sm:text-right text-xs">
                  <div className="text-sub uppercase tracking-wider text-[10px]">Período evaluado</div>
                  <div className="font-semibold text-plum text-sm">{rangeLabel || date}</div>
                  <div className="text-[11px] text-sub">Emitido: {getLimaNow().dateStr}</div>
                </div>
              </div>

              {/* 6 métricas clave de nómina */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-paper border border-line">
                  <div className="text-[10px] uppercase tracking-wider text-sub">Días Laborados</div>
                  <div className="font-display text-2xl text-ink mt-1 tabular-nums">
                    {payrollData.daysWorked}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-paper border border-line">
                  <div className="text-[10px] uppercase tracking-wider text-sub">Jornada Neta</div>
                  <div className="font-display text-2xl text-ink mt-1 tabular-nums">
                    {formatDurationExtended(payrollData.netWorkedMin)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <div className="text-[10px] uppercase tracking-wider text-emerald-800">Horas Extra</div>
                  <div className="font-display text-2xl text-[#15803d] mt-1 tabular-nums">
                    {formatDurationExtended(payrollData.overtimeMin)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200">
                  <div className="text-[10px] uppercase tracking-wider text-sky-800">Permisos</div>
                  <div className="font-display text-2xl text-sky-800 mt-1 tabular-nums">
                    {formatDurationExtended(payrollData.absenceMin)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                  <div className="text-[10px] uppercase tracking-wider text-amber-800">
                    Tardanzas ({payrollData.tardyDays}d)
                  </div>
                  <div className="font-display text-2xl text-amber-800 mt-1 tabular-nums">
                    {formatDurationExtended(payrollData.tardyMin)}
                  </div>
                  <div className="text-[10px] text-red-700 mt-0.5">
                    Adeudado: {formatDurationExtended(payrollData.owedMin)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-purple-50/70 border border-purple-200">
                  <div className="text-[10px] uppercase tracking-wider text-[#742284]">
                    Comisiones ({payrollData.commission.servicesCount} srv)
                  </div>
                  <div className="font-display text-2xl text-[#742284] mt-1 tabular-nums">
                    {formatSoles(payrollData.commission.commissionCents)}
                  </div>
                </div>
              </div>

              {/* Desglose diario detallado */}
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink">
                  Desglose Diario de Asistencias
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-line text-sub">
                        <th className="py-2 pr-3">Fecha</th>
                        <th className="py-2 px-2">Entrada</th>
                        <th className="py-2 px-2">Salida</th>
                        <th className="py-2 px-2">Permisos / Pausas</th>
                        <th className="py-2 px-2 text-right">Jornada Neta</th>
                        <th className="py-2 px-2 text-right">Tardanza</th>
                        <th className="py-2 px-2 text-right">Adeudado</th>
                        <th className="py-2 px-2 text-right text-emerald-700">H. Extra</th>
                        <th className="py-2 pl-2">Estado / Obs.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {payrollData.rows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-sub">
                            Sin registros de asistencia para esta colaboradora en el período seleccionado.
                          </td>
                        </tr>
                      ) : (
                        payrollData.rows.map((r) => {
                          const st = STATUS_META[r.status] ?? {
                            label: r.status,
                            cls: "bg-line text-body",
                          };
                          return (
                            <tr key={r.id}>
                              <td className="py-2 pr-3 font-mono tabular-nums whitespace-nowrap">
                                {r.work_date}
                              </td>
                              <td className="py-2 px-2 font-mono tabular-nums">{r.check_in}</td>
                              <td className="py-2 px-2 font-mono tabular-nums">
                                {r.check_out || "En turno"}
                              </td>
                              <td className="py-2 px-2 text-[11px] text-sub">
                                {r.breaks?.length > 0
                                  ? r.breaks
                                      .map(
                                        (b) =>
                                          `${BREAK_REASON_LABELS[b.reason] || b.reason} (${formatDurationExtended(Number(b.duration_minutes || 0))})`
                                      )
                                      .join(", ")
                                  : formatDurationExtended(r.absence_minutes)}
                              </td>
                              <td className="py-2 px-2 text-right font-medium tabular-nums">
                                {r.check_out
                                  ? formatDurationExtended(computeNetWorkedMinutes(r))
                                  : "—"}
                              </td>
                              <td className="py-2 px-2 text-right text-amber-700 tabular-nums">
                                {formatDurationExtended(r.tardy_minutes)}
                              </td>
                              <td className="py-2 px-2 text-right text-red-700 tabular-nums">
                                {formatDurationExtended(r.owed_minutes)}
                              </td>
                              <td className="py-2 px-2 text-right font-semibold text-[#15803d] tabular-nums">
                                {formatDurationExtended(r.overtime_minutes)}
                              </td>
                              <td className="py-2 pl-2">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${st.cls}`}
                                >
                                  {st.label}
                                </span>
                                {r.exit_reason && (
                                  <div className="text-[10px] text-sub mt-0.5">{r.exit_reason}</div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Firmas de conformidad (ideal para PDF impreso) */}
              <div className="grid grid-cols-2 gap-8 pt-8 mt-4 border-t border-dashed border-line text-center text-xs text-sub">
                <div>
                  <div className="border-t border-ink/40 pt-2 mx-6">
                    Firma de Conformidad — {selectedSpecialist?.full_name || "Colaboradora"}
                  </div>
                </div>
                <div>
                  <div className="border-t border-ink/40 pt-2 mx-6">
                    V°B° Administración — Bel Brows Centro Estética
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: HISTORIAL DE AJUSTES MANUALES (SOLO ADMIN)                    */}
      {/* ==================================================================== */}
      {activeTab === "ajustes" && isAdminRole(userRole) && (
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-3 overflow-x-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                <History className="w-4 h-4 text-plum" />
                Auditoría de Ajustes Manuales ({adjustments.length})
              </h2>
              <button
                type="button"
                onClick={openNewAdjustment}
                className="px-3 py-1.5 rounded-xl bg-plum text-paper text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nuevo Ajuste
              </button>
            </div>

            {adjustments.length === 0 ? (
              <div className="py-10 text-center text-xs text-sub">
                Aún no se han realizado ajustes manuales de asistencia.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-sub">
                    <th className="py-2 pr-3">Fecha Ajuste</th>
                    <th className="py-2 px-3">Responsable</th>
                    <th className="py-2 px-3">Colaboradora / Día</th>
                    <th className="py-2 px-3">Antes</th>
                    <th className="py-2 px-3">Después</th>
                    <th className="py-2 pl-3">Observación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {adjustments.map((adj) => (
                    <tr key={adj.id} className="hover:bg-paper/60 align-top">
                      <td className="py-2.5 pr-3 text-sub font-mono text-[11px] whitespace-nowrap">
                        {adj.createdAt.slice(0, 16).replace("T", " ")}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-ink whitespace-nowrap">
                        {adj.actorName}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-ink">{adj.specialistName || "—"}</div>
                        <div className="text-[10px] font-mono text-sub">{adj.workDate || "—"}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-sub whitespace-nowrap">
                        {adj.before
                          ? `${adj.before.check_in} — ${adj.before.check_out || "Sin salida"} (Pausa ${adj.before.absence_minutes || 0}m)`
                          : "Registro nuevo"}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-emerald-700 whitespace-nowrap">
                        {adj.after
                          ? `${adj.after.check_in} — ${adj.after.check_out || "Sin salida"} (Pausa ${adj.after.absence_minutes || 0}m)`
                          : "—"}
                      </td>
                      <td className="py-2.5 pl-3 text-body max-w-xs">{adj.notes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL AJUSTE MANUAL DE ASISTENCIA (SOLO ADMIN)                       */}
      {/* ==================================================================== */}
      {adjustModalOpen && isAdminRole(userRole) && (
        <div className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#fffdfb] border border-[#c9b496] rounded-3xl max-w-md w-full p-5 space-y-4 shadow-soft">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                <Pencil className="w-4 h-4 text-plum" />
                {adjId ? "Editar Asistencia (Ajuste Manual)" : "Registrar Asistencia Manual"}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustModalOpen(false)}
                className="text-sub hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAdjustment} className="space-y-3 text-xs">
              <div>
                <label className="text-sub block mb-1">Colaboradora</label>
                <select
                  value={adjSpecId}
                  onChange={(e) => setAdjSpecId(e.target.value)}
                  disabled={Boolean(adjId)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink disabled:opacity-70"
                >
                  {allSpecialists.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.full_name} ({sp.specialty})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sub block mb-1">Fecha de registro</label>
                  <input
                    type="date"
                    required
                    value={adjDate}
                    onChange={(e) => setAdjDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink"
                  />
                </div>
                <div>
                  <label className="text-sub block mb-1">Permisos / Pausas (min)</label>
                  <input
                    type="number"
                    min="0"
                    max="720"
                    step="1"
                    value={adjAbsenceMin}
                    onChange={(e) => setAdjAbsenceMin(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sub block mb-1">Hora de entrada</label>
                  <input
                    type="time"
                    required
                    value={adjCheckIn}
                    onChange={(e) => setAdjCheckIn(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-sub block mb-1">Hora de salida (opcional)</label>
                  <input
                    type="time"
                    value={adjCheckOut}
                    onChange={(e) => setAdjCheckOut(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="text-sub block mb-1">Estado</label>
                <select
                  value={adjStatus}
                  onChange={(e) => setAdjStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink"
                >
                  <option value="auto">Automático (según horario oficial)</option>
                  <option value="presente">Presente</option>
                  <option value="tardanza">Tardanza</option>
                  <option value="en_permiso">En permiso</option>
                  <option value="salida_emergencia">Salida de Emergencia</option>
                  <option value="falta">Falta</option>
                </select>
              </div>

              <div>
                <label className="text-sub block mb-1">Observación obligatoria (auditoría)</label>
                <textarea
                  required
                  rows={2}
                  value={adjNotes}
                  onChange={(e) => setAdjNotes(e.target.value)}
                  placeholder="Ej. Olvidó marcar salida al cierre, validado por cámara..."
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-paper border border-line text-body cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={adjSaving}
                  className="px-4 py-2 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium disabled:opacity-60 cursor-pointer"
                >
                  {adjSaving ? "Guardando..." : "Guardar Ajuste"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL FOTOCHECK QR COMPLETO (PLANTILLA BLUSH & GOLD)                 */}
      {/* ==================================================================== */}
      {badgeSpec && (
        <div className="fixed inset-0 z-[60] bg-ink/45 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#fffdfb] border border-[#c9b496] rounded-3xl max-w-sm w-full p-5 space-y-4 text-center shadow-2xl">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-plum">
                Fotocheck QR Completo
              </span>
              <button
                type="button"
                onClick={() => setBadgeSpec(null)}
                className="p-1 rounded-full bg-line text-sub hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div
              id={printMode !== "payroll" ? "thermal-ticket-print-area" : undefined}
              className="rounded-2xl overflow-hidden bg-[#fdf8f4] border border-[#e3d5c3] shadow-soft flex items-center justify-center min-h-[380px]"
            >
              {badgeUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={badgeUrl}
                  alt={`Fotocheck QR ${badgeSpec.full_name}`}
                  className="w-full h-auto max-h-[62vh] object-contain"
                />
              ) : (
                <div className="py-16 text-xs text-sub animate-pulse">
                  Generando fotocheck en alta resolución...
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {badgeUrl && (
                <a
                  href={badgeUrl}
                  download={`Fotocheck-QR-${badgeSpec.full_name.replace(/\s+/g, "_")}.png`}
                  className="py-2.5 rounded-xl bg-paper border border-[#c9b496] hover:border-plum text-ink font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-plum" />
                  Descargar Ficha
                </a>
              )}
              <button
                type="button"
                onClick={handlePrintBadge}
                className="py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Imprimir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
