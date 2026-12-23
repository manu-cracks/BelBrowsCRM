"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Clock, Printer, QrCode, ShieldAlert, X } from "lucide-react";
import { formatMinutesLabel, getLimaNow } from "@/lib/lima-time";
import type { BreakReason, PeriodType, SpecialistRecord } from "@/lib/types";

export default function AsistenciaPage() {
  const [period, setPeriod] = useState<PeriodType>("diario");
  const [date, setDate] = useState(() => getLimaNow().dateStr);
  const [rangeLabel, setRangeLabel] = useState("");
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [attendances, setAttendances] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Marcación QR en Recepción
  const [qrInput, setQrInput] = useState("");
  const [action, setAction] = useState<
    "entrada" | "pausa_inicio" | "pausa_fin" | "salida" | "emergencia"
  >("entrada");
  const [breakReason, setBreakReason] = useState<BreakReason>("almuerzo");
  const [emergencyReason, setEmergencyReason] = useState("");

  // Escáner Cámara
  const [cameraOn, setCameraOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Fotocheck QR Modal
  const [badgeSpec, setBadgeSpec] = useState<SpecialistRecord | null>(null);
  const [badgeUrl, setBadgeUrl] = useState("");

  const loadData = useCallback(async () => {
    const [catRes, attRes] = await Promise.all([
      fetch("/api/catalogs", { cache: "no-store" }),
      fetch(`/api/attendance?period=${period}&date=${date}`, { cache: "no-store" }),
    ]);
    if (catRes.ok) {
      const c = (await catRes.json()) as { specialists: SpecialistRecord[] };
      setSpecialists(c.specialists || []);
      if (c.specialists?.length > 0 && !qrInput) {
        setQrInput(c.specialists[0].qr_code);
      }
    }
    if (attRes.ok) {
      const a = (await attRes.json()) as { attendances: any[]; range: { label: string } };
      setAttendances(a.attendances || []);
      setRangeLabel(a.range?.label || "");
    }
  }, [period, date, qrInput]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!badgeSpec) return;
    let active = true;
    const renderBadge = async () => {
      try {
        const { default: QRCode } = await import("qrcode");
        const url = await QRCode.toDataURL(badgeSpec.qr_code, { width: 240, margin: 1 });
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
      setFeedback(null);
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qrOrSpecialistId: codeToUse,
          action,
          reason: action === "pausa_inicio" ? breakReason : undefined,
          notes: action === "emergencia" ? emergencyReason : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string; result?: any };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "No se pudo registrar la marcación." });
        return;
      }
      setEmergencyReason("");
      setFeedback({
        type: "ok",
        text: `${data.result.specialistName}: ${action.toUpperCase()} registrada a las ${data.result.time}.`,
      });
      loadData();
    },
    [action, breakReason, emergencyReason, loadData]
  );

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
        const [{ default: jsQR }, stream] = await Promise.all([
          import("jsqr"),
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment" },
          }),
        ]);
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
                submitQrAction(decoded.data);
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
          text: "No se pudo acceder a la cámara. Usa lector físico o selección manual.",
        });
        setCameraOn(false);
      }
    };
    start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stopCamera();
    };
  }, [cameraOn, stopCamera, submitQrAction]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="eyebrow mb-2">Equipo</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal text-ink tracking-tight">Asistencia por QR y Nómina</h1>
          <p className="text-xs text-sub">
            Escáner en recepción sin login de trabajadoras · Periodo:{" "}
            <strong className="text-plum-soft">{rangeLabel}</strong>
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
        <div
          className={`p-3 rounded-xl border text-xs flex justify-between ${
            feedback.type === "ok"
              ? "bg-emerald-50 border-emerald-500/40 text-emerald-700"
              : "bg-rose-50 border-rose-500/40 text-rose-700"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Panel de Marcación QR */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-card border border-plum/30 rounded-2xl p-5 space-y-4 shadow-soft">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink flex items-center gap-2">
              <QrCode className="w-4 h-4 text-plum" />
              Punto de Marcación QR
            </h2>
            <button
              type="button"
              onClick={() => setCameraOn((prev) => !prev)}
              className="px-3 py-1.5 rounded-xl bg-line hover:bg-line-strong text-xs text-plum-soft font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              {cameraOn ? "Cerrar Cámara" : "Escanear Cámara"}
            </button>
          </div>

          {cameraOn && (
            <div className="rounded-xl overflow-hidden bg-black border border-line">
              <video ref={videoRef} className="w-full h-48 object-cover" muted playsInline />
              <canvas ref={canvasRef} className="hidden" />
            </div>
          )}

          <div className="space-y-2 text-xs">
            <label className="text-sub block">Especialista o Código QR escaneado</label>
            <select
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink"
            >
              {specialists.map((sp) => (
                <option key={sp.id} value={sp.qr_code}>
                  {sp.full_name} ({sp.qr_code})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="O escanea código QR aquí..."
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line font-mono text-plum-soft"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            {(
              [
                { id: "entrada", label: "Entrada" },
                { id: "salida", label: "Salida Definitiva" },
                { id: "pausa_inicio", label: "Iniciar Pausa" },
                { id: "pausa_fin", label: "Fin de Pausa" },
                { id: "emergencia", label: "Salida Emergencia" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setAction(btn.id)}
                className={`py-2 px-2.5 rounded-xl font-medium cursor-pointer ${
                  action === btn.id
                    ? "bg-plum text-paper font-medium"
                    : "bg-paper border border-line text-body"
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
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            >
              <option value="almuerzo">Almuerzo</option>
              <option value="medico">Médico</option>
              <option value="personal">Personal</option>
              <option value="familiar">Familiar</option>
              <option value="otros">Otros</option>
            </select>
          )}

          {action === "emergencia" && (
            <input
              type="text"
              value={emergencyReason}
              onChange={(e) => setEmergencyReason(e.target.value)}
              placeholder="Motivo obligatorio de emergencia..."
              className="w-full px-3 py-2 rounded-xl bg-paper border border-rose-300 text-xs text-ink"
            />
          )}

          <button
            type="button"
            onClick={() => submitQrAction(qrInput)}
            className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-paper font-medium text-xs cursor-pointer"
          >
            Registrar Marcación Ahora
          </button>

          <div className="pt-3 border-t border-line space-y-1.5">
            <div className="text-[11px] font-medium text-sub uppercase">Fotochecks QR</div>
            <div className="flex flex-wrap gap-1.5">
              {specialists.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setBadgeSpec(sp)}
                  className="px-2.5 py-1 rounded-lg bg-paper border border-line text-[11px] text-body hover:border-plum cursor-pointer"
                >
                  QR: {sp.full_name.split(" ")[0]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Tabla de Marcaciones y Nómina */}
        <div className="lg:col-span-2 bg-card border border-line rounded-2xl p-5 space-y-3 overflow-x-auto shadow-soft">
          <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink flex items-center gap-2">
            <Clock className="w-4 h-4 text-plum" />
            Registros de Asistencia y Horas Extra ({attendances.length})
          </h2>

          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-sub">
                <th className="py-2">Fecha</th>
                <th className="py-2">Especialista</th>
                <th className="py-2">Estado</th>
                <th className="py-2">Entrada / Salida</th>
                <th className="py-2 text-right">Tardanza</th>
                <th className="py-2 text-right">Pausas</th>
                <th className="py-2 text-right">Adeudado</th>
                <th className="py-2 text-right text-emerald-600">H. Extra</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {attendances.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 text-sub">{a.work_date}</td>
                  <td className="py-2.5 font-medium text-ink">{a.specialist_name}</td>
                  <td className="py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                        a.status === "presente"
                          ? "bg-emerald-500/15 text-emerald-700"
                          : a.status === "tardanza"
                            ? "bg-plum/20 text-plum-soft"
                            : a.status === "salida_emergencia"
                              ? "bg-rose-500/20 text-rose-700"
                              : "bg-sky-500/15 text-sky-700"
                      }`}
                    >
                      {a.status}
                    </span>
                    {a.exit_reason && (
                      <div className="text-[10px] text-rose-700 flex items-center gap-1 mt-0.5">
                        <ShieldAlert className="w-3 h-3" />
                        {a.exit_reason}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 font-mono text-body-strong">
                    {a.check_in} — {a.check_out || "En turno"}
                  </td>
                  <td className="py-2.5 text-right text-plum-soft">
                    {formatMinutesLabel(a.tardy_minutes)}
                  </td>
                  <td className="py-2.5 text-right text-sub">
                    {formatMinutesLabel(a.absence_minutes)}
                  </td>
                  <td className="py-2.5 text-right text-rose-700">
                    {formatMinutesLabel(a.owed_minutes)}
                  </td>
                  <td className="py-2.5 text-right font-medium text-emerald-600">
                    {formatMinutesLabel(a.overtime_minutes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Fotocheck QR */}
      {badgeSpec && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-line rounded-3xl max-w-xs w-full p-5 space-y-4 text-center shadow-soft">
            <div className="flex justify-between items-center">
              <span className="text-xs font-medium text-plum-soft">Fotocheck QR Asistencia</span>
              <button type="button" onClick={() => setBadgeSpec(null)} className="text-sub">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div id="thermal-ticket-print-area" className="bg-[#ffffff] text-[#1c1c1c] rounded-2xl p-4 space-y-2">
              <div className="font-medium text-sm">BELL PRO SYSTEM</div>
              {badgeUrl && <img src={badgeUrl} alt="QR" className="mx-auto w-44 h-44" />}
              <div className="font-medium text-sm">{badgeSpec.full_name}</div>
              <div className="text-xs text-faint">{badgeSpec.specialty}</div>
              <div className="font-mono text-[11px]">{badgeSpec.qr_code}</div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full py-2.5 rounded-xl bg-plum text-paper font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Imprimir Fotocheck
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
