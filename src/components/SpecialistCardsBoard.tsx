"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarOff,
  CreditCard,
  Download,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Power,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { renderFullQrBadgeDataUrl } from "@/lib/qr-badge-canvas";
import type { ServiceCategory, SpecialistRecord, SpecialistSkill } from "@/lib/types";

interface SpecialistCardsBoardProps {
  specialists: SpecialistRecord[];
  skills: SpecialistSkill[];
  categories: ServiceCategory[];
  isAdmin: boolean;
  editingId: string | null;
  onEdit: (sp: SpecialistRecord) => void;
  onGivePermission: (sp: SpecialistRecord) => void;
  onToggleActive: (sp: SpecialistRecord) => Promise<void>;
  onDelete: (sp: SpecialistRecord) => Promise<void>;
}

export function SpecialistCardsBoard({
  specialists,
  skills,
  categories,
  isAdmin,
  editingId,
  onEdit,
  onGivePermission,
  onToggleActive,
  onDelete,
}: SpecialistCardsBoardProps) {
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Lightbox puro de foto (SOLO ver foto en grande, nunca abre edición)
  const [lightboxSpec, setLightboxSpec] = useState<SpecialistRecord | null>(null);

  // Modal de Fotocheck QR oficial
  const [badgeSpec, setBadgeSpec] = useState<SpecialistRecord | null>(null);
  const [badgeUrl, setBadgeUrl] = useState<string>("");
  const [badgeLoading, setBadgeLoading] = useState(false);

  const counts = useMemo(() => {
    const active = specialists.filter((s) => s.is_active === 1).length;
    const inactive = specialists.length - active;
    return { total: specialists.length, active, inactive };
  }, [specialists]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return specialists.filter((sp) => {
      if (statusFilter === "active" && sp.is_active !== 1) return false;
      if (statusFilter === "inactive" && sp.is_active === 1) return false;
      if (q) {
        const hay = `${sp.full_name} ${sp.specialty} ${sp.phone || ""} ${sp.dni || ""} ${sp.email || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [specialists, statusFilter, search]);

  const openBadgeModal = async (sp: SpecialistRecord) => {
    setBadgeSpec(sp);
    setBadgeUrl("");
    setBadgeLoading(true);
    try {
      const url = await renderFullQrBadgeDataUrl({
        fullName: sp.full_name,
        specialty: sp.specialty,
        qrCode: sp.qr_code,
      });
      setBadgeUrl(url);
    } finally {
      setBadgeLoading(false);
    }
  };

  const downloadBadge = () => {
    if (!badgeUrl || !badgeSpec) return;
    const a = document.createElement("a");
    a.href = badgeUrl;
    const slug = badgeSpec.full_name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    a.download = `fotocheck-belbrows-${slug || badgeSpec.id}.png`;
    a.click();
  };

  const handleToggle = async (sp: SpecialistRecord) => {
    const verb = sp.is_active === 1 ? "desactivar" : "reactivar";
    if (!window.confirm(`¿Deseas ${verb} a ${sp.full_name}?`)) return;
    setBusyId(sp.id);
    try {
      await onToggleActive(sp);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (sp: SpecialistRecord) => {
    if (
      !window.confirm(
        `¿Eliminar definitivamente a ${sp.full_name}?\n\nNota: Si tiene citas, ventas o asistencias registradas, el sistema protegerá su historial y te sugerirá Desactivar.`
      )
    ) {
      return;
    }
    setBusyId(sp.id);
    try {
      await onDelete(sp);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabecera del tablero: filtros + buscador */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink mr-1">
            Personal y Equipo ({counts.total})
          </h3>
          <div className="inline-flex items-center rounded-xl bg-card border border-line p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                statusFilter === "all"
                  ? "bg-plum text-paper font-medium"
                  : "text-sub hover:text-plum"
              }`}
            >
              Todos ({counts.total})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("active")}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                statusFilter === "active"
                  ? "bg-emerald-600 text-white font-medium"
                  : "text-sub hover:text-emerald-700"
              }`}
            >
              Activos ({counts.active})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("inactive")}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                statusFilter === "inactive"
                  ? "bg-rose-600 text-white font-medium"
                  : "text-sub hover:text-rose-700"
              }`}
            >
              Inactivos ({counts.inactive})
            </button>
          </div>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-mute absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar nombre, DNI o área..."
            className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-card border border-line focus:border-plum outline-none text-xs text-ink"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-mute hover:text-plum cursor-pointer"
              aria-label="Limpiar búsqueda"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Tablero de fichas verticales */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-card border border-line p-8 text-center text-xs text-sub">
          No hay colaboradoras que coincidan con este filtro.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((sp) => {
            const isActive = sp.is_active === 1;
            const isBusy = busyId === sp.id;
            const isEditing = editingId === sp.id;
            const spSkills = skills
              .filter((sk) => sk.specialist_id === sp.id)
              .map((sk) => categories.find((c) => c.id === sk.category_id)?.name)
              .filter(Boolean) as string[];

            return (
              <div
                key={sp.id}
                className={`p-[3px] rounded-3xl border shadow-soft transition ${
                  isEditing
                    ? "border-plum bg-lilac/40"
                    : isActive
                    ? "border-[#c9b496] bg-[#fffdfb]/92"
                    : "border-line bg-paper/75 opacity-80"
                }`}
              >
                <div className="h-full rounded-[21px] border border-[#e5dac9] bg-card p-5 flex flex-col justify-between gap-4">
                  {/* Cabecera superior: Estado + Rotación */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider border ${
                          isActive
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-rose-50 text-rose-700 border-rose-200"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isActive ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                        />
                        {isActive ? "Activo" : "Inactivo"}
                      </span>
                      <span className="text-[10px] font-medium text-mute uppercase tracking-wider tabular-nums">
                        Rotación #{sp.rotation_order}
                      </span>
                    </div>

                    {/* Foto de perfil interactiva (SOLO abre lightbox en grande) */}
                    <div className="flex flex-col items-center text-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setLightboxSpec(sp)}
                        title="Ver foto en grande"
                        className="group relative w-24 h-24 rounded-full p-[3px] border-2 border-[#c9b496] bg-paper shadow-soft overflow-hidden cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-plum"
                      >
                        {sp.photo_url ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={sp.photo_url}
                            alt={sp.full_name}
                            className="w-full h-full rounded-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="w-full h-full rounded-full bg-[#faf8f5] flex items-center justify-center p-2.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src="/images/belbrows-logo-plum.png"
                              alt="Bel Brows"
                              className="w-full h-full object-contain opacity-90 transition-transform duration-300 group-hover:scale-105"
                            />
                          </div>
                        )}
                      </button>

                      <div className="space-y-0.5 max-w-full">
                        <h4 className="font-display text-lg text-ink leading-snug break-words">
                          {sp.full_name}
                        </h4>
                        <p className="text-xs font-medium text-plum-soft">{sp.specialty}</p>
                      </div>
                    </div>

                    {/* Bloque de datos personales */}
                    <div className="rounded-2xl bg-paper/75 border border-line/90 p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sub">
                          <Phone className="w-3.5 h-3.5 text-mute shrink-0" />
                          Celular
                        </span>
                        <span className="font-mono text-ink tabular-nums">
                          {sp.phone || "—"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sub">
                          <CreditCard className="w-3.5 h-3.5 text-mute shrink-0" />
                          DNI
                        </span>
                        <span className="font-mono text-ink tabular-nums">
                          {sp.dni || "—"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sub shrink-0">
                          <Mail className="w-3.5 h-3.5 text-mute shrink-0" />
                          Correo
                        </span>
                        <span className="text-ink truncate max-w-[165px]" title={sp.email || ""}>
                          {sp.email || "—"}
                        </span>
                      </div>
                    </div>

                    {/* Especialidades / Habilidades */}
                    <div className="space-y-1.5">
                      <div className="text-[10px] uppercase tracking-[0.18em] text-mute flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-plum-soft" />
                        Especialidades
                      </div>
                      {spSkills.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {spSkills.map((sk) => (
                            <span
                              key={sk}
                              className="px-2.5 py-0.5 rounded-full text-[11px] bg-lilac/70 text-plum border border-line-strong"
                            >
                              {sk}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-mute italic">Sin categorías asignadas</p>
                      )}
                    </div>
                  </div>

                  {/* Pie de ficha: Fotocheck QR + Atajos directos (solo Admin/Superadmin) */}
                  <div className="pt-3 border-t border-line/80 space-y-2">
                    <button
                      type="button"
                      onClick={() => openBadgeModal(sp)}
                      className="w-full py-2 px-3 rounded-xl bg-paper hover:bg-lilac border border-[#c9b496] text-ink text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <QrCode className="w-3.5 h-3.5 text-plum" />
                      <span>Ver Fotocheck QR</span>
                      <span className="text-[10px] font-mono text-mute ml-1 hidden sm:inline">
                        ({sp.qr_code})
                      </span>
                    </button>

                    {isAdmin && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onGivePermission(sp)}
                          className="py-1.5 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition disabled:opacity-50"
                        >
                          <CalendarOff className="w-3 h-3" />
                          <span>Permiso</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onEdit(sp)}
                          className="py-1.5 px-2.5 rounded-xl bg-card hover:bg-lilac border border-line-strong text-plum text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition disabled:opacity-50"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Editar</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggle(sp)}
                          className={`py-1.5 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition disabled:opacity-50 ${
                            isActive
                              ? "bg-paper hover:bg-rose-50 border-line text-sub hover:text-rose-700 hover:border-rose-200"
                              : "bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700"
                          }`}
                        >
                          <Power className="w-3 h-3" />
                          <span>{isActive ? "Desactivar" : "Activar"}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(sp)}
                          className="py-1.5 px-2.5 rounded-xl bg-rose-50/70 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Eliminar</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox puro de foto de perfil (SOLO visualiza la foto en grande) */}
      {lightboxSpec && (
        <div
          className="fixed inset-0 lg:left-[292px] z-[70] bg-ink/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxSpec(null)}
        >
          <div
            className="relative max-w-md w-full rounded-3xl bg-card border border-[#c9b496] p-4 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-display text-lg text-ink truncate">
                  {lightboxSpec.full_name}
                </div>
                <div className="text-xs text-sub truncate">{lightboxSpec.specialty}</div>
              </div>
              <button
                type="button"
                onClick={() => setLightboxSpec(null)}
                aria-label="Cerrar foto"
                className="p-2 rounded-xl hover:bg-lilac text-sub hover:text-plum cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-square w-full rounded-2xl overflow-hidden bg-[#faf8f5] border border-line flex items-center justify-center">
              {lightboxSpec.photo_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={lightboxSpec.photo_url}
                  alt={lightboxSpec.full_name}
                  className="w-full h-full object-cover"
                />
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src="/images/belbrows-logo-plum.png"
                  alt="Bel Brows"
                  className="w-2/3 h-2/3 object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Fotocheck QR oficial */}
      {badgeSpec && (
        <div
          className="fixed inset-0 lg:left-[292px] z-[70] bg-ink/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setBadgeSpec(null)}
        >
          <div
            className="relative max-w-sm w-full rounded-3xl bg-card border border-[#c9b496] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="eyebrow">Fotocheck QR</div>
                <div className="font-display text-lg text-ink truncate">
                  {badgeSpec.full_name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBadgeSpec(null)}
                aria-label="Cerrar fotocheck"
                className="p-2 rounded-xl hover:bg-lilac text-sub hover:text-plum cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden border border-line bg-paper flex items-center justify-center min-h-[340px]">
              {badgeLoading ? (
                <div className="flex items-center gap-2 text-xs text-sub">
                  <Loader2 className="w-4 h-4 animate-spin text-plum" />
                  <span>Generando Fotocheck oficial…</span>
                </div>
              ) : badgeUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={badgeUrl}
                  alt={`Fotocheck QR ${badgeSpec.full_name}`}
                  className="w-full h-auto max-h-[55vh] object-contain"
                />
              ) : (
                <p className="text-xs text-sub">No se pudo generar el fotocheck.</p>
              )}
            </div>

            <button
              type="button"
              disabled={!badgeUrl || badgeLoading}
              onClick={downloadBadge}
              className="w-full py-2.5 px-4 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-50 text-paper text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer shadow-soft"
            >
              <Download className="w-4 h-4" />
              <span>Descargar Fotocheck PNG</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
