"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarOff, Camera, Copy, Eye, EyeOff, FolderTree, KeyRound, Pencil, Plus, Search, Settings, ShieldCheck, Trash2, Users } from "lucide-react";
import { formatSoles, solesToCents } from "@/lib/finance-math";
import { getCategoryVisual } from "@/lib/category-theme";
import { ToastBanner } from "@/components/ToastBanner";
import { SpecialistCardsBoard } from "@/components/SpecialistCardsBoard";
import { isAdminRole } from "@/lib/types";
import type {
  AttendanceSettings,
  BonusSetting,
  SalonConfig,
  ServiceCategory,
  ServiceRecord,
  ServiceSubcategory,
  SpecialistBlock,
  SpecialistRecord,
  SpecialistSkill,
  UserRole,
} from "@/lib/types";

export default function CatalogosPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"servicios" | "especialistas" | "config">("servicios");
  const [userRole, setUserRole] = useState<UserRole>("recepcionista");
  const [staffAccounts, setStaffAccounts] = useState<Array<{ id: string; username: string; full_name: string; role: string }>>([]);
  const [resetUserId, setResetUserId] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetSaving, setResetSaving] = useState(false);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [subcategories, setSubcategories] = useState<ServiceSubcategory[]>([]);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [allSpecialists, setAllSpecialists] = useState<SpecialistRecord[]>([]);
  const [skills, setSkills] = useState<SpecialistSkill[]>([]);
  const [blocks, setBlocks] = useState<SpecialistBlock[]>([]);
  const [salonConfig, setSalonConfig] = useState<SalonConfig | null>(null);
  const [attSettings, setAttSettings] = useState<AttendanceSettings | null>(null);
  const [bonusSettings, setBonusSettings] = useState<BonusSetting[]>([]);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Form Nuevo / Editar Servicio
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [srvCatId, setSrvCatId] = useState("cat-pestanas");
  const [srvSubId, setSrvSubId] = useState("");
  const [srvName, setSrvName] = useState("");
  const [srvPrice, setSrvPrice] = useState("");
  const [srvDuration, setSrvDuration] = useState("");
  const [srvCommType, setSrvCommType] = useState<"percent" | "fixed">("percent");
  const [srvCommVal, setSrvCommVal] = useState("");

  // Filtros de servicios
  const [srvSearch, setSrvSearch] = useState("");
  const [srvFilter, setSrvFilter] = useState<string>("todos");

  // Form Especialista (crear o editar — solo Admin/Superadmin)
  const [editingEspId, setEditingEspId] = useState<string | null>(null);
  const [editingEspQr, setEditingEspQr] = useState<string | null>(null);
  const [editingEspActive, setEditingEspActive] = useState<number>(1);
  const [espName, setEspName] = useState("");
  const [espSpecialty, setEspSpecialty] = useState("Pestañas & Spa");
  const [espPhone, setEspPhone] = useState("");
  const [espDni, setEspDni] = useState("");
  const [espEmail, setEspEmail] = useState("");
  const [espRotation, setEspRotation] = useState("1");
  const [espCatIds, setEspCatIds] = useState<string[]>([]);
  const [espPhotoFile, setEspPhotoFile] = useState<File | null>(null);
  const [espPhotoPreview, setEspPhotoPreview] = useState<string | null>(null);
  const [espExistingPhoto, setEspExistingPhoto] = useState<string | null>(null);
  const [espRemovePhoto, setEspRemovePhoto] = useState(false);

  // Form Bloqueo Largo
  const [blkSpecId, setBlkSpecId] = useState("");
  const [blkStart, setBlkStart] = useState("");
  const [blkEnd, setBlkEnd] = useState("");
  const [blkReason, setBlkReason] = useState("");

  // Config
  const [cfgName, setCfgName] = useState("Bell Pro System");
  const [cfgAdvance, setCfgAdvance] = useState("10");
  const [cfgCardPct, setCfgCardPct] = useState("3");

  const loadCatalogs = useCallback(async () => {
    const [meRes, catRes] = await Promise.all([
      fetch("/api/auth/me", { cache: "no-store" }),
      fetch("/api/catalogs", { cache: "no-store" }),
    ]);
    if (meRes.ok) {
      const me = (await meRes.json()) as { user: { role: UserRole } };
      setUserRole(me.user.role);
      if (!isAdminRole(me.user.role)) {
        router.replace("/dashboard/agenda");
        return;
      }
      const staffRes = await fetch("/api/auth/admin-reset-password", { cache: "no-store" });
      if (staffRes.ok) {
        const s = (await staffRes.json()) as { users?: Array<{ id: string; username: string; full_name: string; role: string }> };
        const list = s.users || [];
        setStaffAccounts(list);
        if (list.length > 0) setResetUserId((prev) => prev || list[0].id);
      }
    }
    if (catRes.ok) {
      const d = (await catRes.json()) as any;
      setCategories(d.categories || []);
      setSubcategories(d.subcategories || []);
      setServices(d.services || []);
      setSpecialists(d.specialists || []);
      setAllSpecialists(d.allSpecialists || d.specialists || []);
      setSkills(d.skills || []);
      setBlocks(d.blocks || []);
      setSalonConfig(d.salonConfig);
      setAttSettings(d.attendanceSettings);
      setBonusSettings(d.bonusSettings || []);
      if (d.salonConfig) {
        setCfgName(d.salonConfig.business_name);
        setCfgAdvance(((d.salonConfig.reference_advance_cents || 1000) / 100).toString());
        setCfgCardPct(String(d.salonConfig.card_surcharge_pct ?? 3));
      }
      if (d.specialists?.length > 0 && !blkSpecId) {
        setBlkSpecId(d.specialists[0].id);
      }
    }
  }, [blkSpecId]);

  useEffect(() => {
    loadCatalogs();
  }, [loadCatalogs]);

  const selectedCategory = categories.find((c) => c.id === srvCatId);
  const availableSubs = subcategories.filter((sc) => sc.category_id === srvCatId);

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/catalogs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_service",
        id: editingServiceId || undefined,
        categoryId: srvCatId,
        subcategoryId: srvSubId || null,
        name: srvName,
        priceCents: solesToCents(srvPrice),
        durationMinutes: Number(srvDuration),
        commissionType: srvCommType,
        commissionValue:
          srvCommType === "fixed" ? solesToCents(srvCommVal) : Number(srvCommVal),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "Error guardando servicio." });
      return;
    }
    const wasEditing = Boolean(editingServiceId);
    setEditingServiceId(null);
    setSrvName("");
    setFeedback({
      type: "ok",
      text: wasEditing
        ? "Servicio actualizado y caché KV refrescada."
        : "Servicio creado y caché KV invalidada.",
    });
    loadCatalogs();
  };

  const startEditService = (s: ServiceRecord) => {
    setEditingServiceId(s.id);
    setSrvCatId(s.category_id);
    setSrvSubId(s.subcategory_id || "");
    setSrvName(s.name);
    setSrvPrice(String(Math.round(s.price_cents / 100)));
    setSrvDuration(String(s.duration_minutes));
    setSrvCommType(s.commission_type);
    setSrvCommVal(
      s.commission_type === "fixed"
        ? String(Math.round(s.commission_value / 100))
        : String(s.commission_value)
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEditService = () => {
    setEditingServiceId(null);
    setSrvName("");
    setSrvPrice("");
    setSrvDuration("");
    setSrvCommType("percent");
    setSrvCommVal("");
  };

  const filteredServices = useMemo(() => {
    const q = srvSearch.trim().toLowerCase();
    return services.filter((s) => {
      if (srvFilter === "salon_spa" && s.business_unit !== "salon_spa") return false;
      if (srvFilter === "micropigmentacion" && s.business_unit !== "micropigmentacion") return false;
      if (
        srvFilter !== "todos" &&
        srvFilter !== "salon_spa" &&
        srvFilter !== "micropigmentacion" &&
        s.category_id !== srvFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${s.name} ${s.category_name || ""} ${s.subcategory_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [services, srvSearch, srvFilter]);

  const handleCopyPriceMenu = async () => {
    const grouped = new Map<string, ServiceRecord[]>();
    for (const s of services) {
      const key =
        s.business_unit === "micropigmentacion"
          ? `✨ ${s.subcategory_name || "Micropigmentación"}`
          : `🌿 ${s.category_name || "Servicios"}`;
      const arr = grouped.get(key) ?? [];
      arr.push(s);
      grouped.set(key, arr);
    }
    const lines = ["✨ *BEL BROWS CENTRO ESTÉTICA — CARTA DE SERVICIOS*", ""];
    for (const [group, items] of grouped.entries()) {
      lines.push(`*${group}*`);
      for (const s of items) {
        lines.push(`• ${s.name} (${s.duration_minutes} min) — *${formatSoles(s.price_cents)}*`);
      }
      lines.push("");
    }
    lines.push("💳 Aceptamos Efectivo y Yape. ¡Reserva tu cita!");
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setFeedback({ type: "ok", text: "Carta de servicios y precios copiada para WhatsApp." });
    } catch {
      setFeedback({ type: "err", text: "No se pudo copiar al portapapeles." });
    }
  };

  const compressProfilePhoto = (file: File): Promise<File> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const size = 400;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas no disponible"));
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        canvas.toBlob(
          (blob) => {
            if (!blob) return reject(new Error("No se pudo comprimir la foto"));
            resolve(new File([blob], "profile.webp", { type: "image/webp" }));
          },
          "image/webp",
          0.82
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Imagen inválida"));
      };
      img.src = objectUrl;
    });
  };

  const handleSelectSpecialistPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    try {
      const compressed = await compressProfilePhoto(raw);
      setEspPhotoFile(compressed);
      setEspPhotoPreview(URL.createObjectURL(compressed));
      setEspRemovePhoto(false);
    } catch {
      setFeedback({ type: "err", text: "No se pudo procesar la foto seleccionada." });
    }
  };

  const startEditSpecialist = (sp: SpecialistRecord) => {
    setEditingEspId(sp.id);
    setEditingEspQr(sp.qr_code);
    setEditingEspActive(sp.is_active ?? 1);
    setEspName(sp.full_name);
    setEspSpecialty(sp.specialty);
    setEspPhone(sp.phone || "");
    setEspDni(sp.dni || "");
    setEspEmail(sp.email || "");
    setEspRotation(String(sp.rotation_order ?? 1));
    setEspPhotoFile(null);
    setEspPhotoPreview(null);
    setEspExistingPhoto(sp.photo_url || null);
    setEspRemovePhoto(false);
    const currentCatIds = skills
      .filter((sk) => sk.specialist_id === sp.id && sk.category_id)
      .map((sk) => sk.category_id as string);
    setEspCatIds(currentCatIds);
    document.getElementById("specialist-form-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const resetSpecialistForm = () => {
    setEditingEspId(null);
    setEditingEspQr(null);
    setEditingEspActive(1);
    setEspName("");
    setEspSpecialty("Pestañas & Spa");
    setEspPhone("");
    setEspDni("");
    setEspEmail("");
    setEspRotation("1");
    setEspCatIds([]);
    setEspPhotoFile(null);
    setEspPhotoPreview(null);
    setEspExistingPhoto(null);
    setEspRemovePhoto(false);
  };

  const handleSaveSpecialist = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const isEditing = Boolean(editingEspId);
    const res = await fetch("/api/catalogs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_specialist",
        id: editingEspId || undefined,
        qrCode: editingEspQr || undefined,
        isActive: editingEspActive,
        fullName: espName,
        specialty: espSpecialty,
        phone: espPhone,
        dni: espDni,
        email: espEmail,
        rotationOrder: Number(espRotation),
        categoryIds: espCatIds,
      }),
    });
    const data = (await res.json()) as { error?: string; id?: string; qrCode?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "Error guardando especialista." });
      return;
    }
    const targetId = data.id || editingEspId;
    if (targetId && espPhotoFile) {
      const fd = new FormData();
      fd.append("file", espPhotoFile);
      await fetch(`/api/catalogs/specialist-photo/${targetId}`, { method: "POST", body: fd });
    } else if (targetId && espRemovePhoto) {
      await fetch(`/api/catalogs/specialist-photo/${targetId}`, { method: "DELETE" });
    }

    resetSpecialistForm();
    setFeedback({
      type: "ok",
      text: isEditing
        ? `Ficha y habilidades actualizadas (QR ${data.qrCode} conservado).`
        : `Especialista registrada con QR ${data.qrCode} (caché KV actualizada).`,
    });
    loadCatalogs();
  };

  const handleToggleSpecialist = async (sp: SpecialistRecord) => {
    setFeedback(null);
    const nextActive = sp.is_active === 1 ? 0 : 1;
    const res = await fetch("/api/catalogs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "toggle_specialist",
        specialistId: sp.id,
        isActive: nextActive,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "No se pudo cambiar el estado." });
      return;
    }
    setFeedback({
      type: "ok",
      text: nextActive === 1 ? `${sp.full_name} reactivada.` : `${sp.full_name} desactivada.`,
    });
    loadCatalogs();
  };

  const handleDeleteSpecialist = async (sp: SpecialistRecord) => {
    setFeedback(null);
    const res = await fetch("/api/catalogs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "delete_specialist",
        specialistId: sp.id,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "No se pudo eliminar especialista." });
      return;
    }
    if (editingEspId === sp.id) resetSpecialistForm();
    setFeedback({ type: "ok", text: `${sp.full_name} eliminada del equipo.` });
    loadCatalogs();
  };

  const handleGivePermissionShortcut = (sp: SpecialistRecord) => {
    setBlkSpecId(sp.id);
    setFeedback({
      type: "ok",
      text: `Completa el rango de fechas y motivo para otorgar permiso a ${sp.full_name}.`,
    });
    document.getElementById("specialist-permission-card")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/catalogs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_block",
        specialistId: blkSpecId,
        startDate: blkStart,
        endDate: blkEnd,
        reason: blkReason,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "Error creando permiso largo." });
      return;
    }
    setBlkReason("");
    setFeedback({ type: "ok", text: "Permiso largo registrado. Agenda bloqueada en esas fechas." });
    loadCatalogs();
  };

  const handleDeactivateBlock = async (blockId: string) => {
    await fetch("/api/catalogs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "deactivate_block", blockId }),
    });
    loadCatalogs();
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const res1 = await fetch("/api/catalogs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_salon_config",
        businessName: cfgName,
        referenceAdvanceCents: solesToCents(cfgAdvance),
        cardSurchargePct: Number(cfgCardPct),
      }),
    });
    if (attSettings) {
      await fetch("/api/catalogs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_attendance_settings",
          weekdayEntryTime: attSettings.weekday_entry_time,
          weekdayExitTime: attSettings.weekday_exit_time,
          weekdayEntryToleranceMin: attSettings.weekday_entry_tolerance_min,
          weekdayExitToleranceMin: attSettings.weekday_exit_tolerance_min,
          sundayEntryTime: attSettings.sunday_entry_time,
          sundayExitTime: attSettings.sunday_exit_time,
          sundayEntryToleranceMin: attSettings.sunday_entry_tolerance_min,
          sundayExitToleranceMin: attSettings.sunday_exit_tolerance_min,
          sundayEnabled: Number(attSettings.sunday_enabled ?? 0) === 1,
        }),
      });
    }
    if (bonusSettings.length > 0) {
      await fetch("/api/catalogs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_bonus_settings",
          rules: bonusSettings.map((b) => ({
            dayOfWeek: b.day_of_week,
            bonusStartTime: b.bonus_start_time,
            isActive: b.is_active === 1,
          })),
        }),
      });
    }
    if (res1.ok) {
      setFeedback({ type: "ok", text: "Configuración global guardada y caché KV invalidada." });
      loadCatalogs();
    } else {
      const err = (await res1.json()) as { error?: string };
      setFeedback({ type: "err", text: err.error || "Solo admin puede guardar configuración." });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="eyebrow mb-2">Configuración</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal text-ink tracking-tight">Catálogos (3 Niveles), Equipo y Config</h1>
          <p className="text-xs text-sub">
            Lectura acelerada desde Cloudflare KV con invalidación automática al editar
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCopyPriceMenu}
            className="px-3.5 py-2 rounded-xl bg-[#f4fcf6] hover:bg-[#e5f6eb] border border-[#a9d7ba] text-[#15803d] text-xs font-medium flex items-center gap-1.5 cursor-pointer shadow-soft"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copiar Carta WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("servicios")}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
              tab === "servicios"
                ? "bg-plum text-paper"
                : "bg-card border border-line text-body"
            }`}
          >
            <FolderTree className="w-4 h-4" />
            Servicios
          </button>
          <button
            type="button"
            onClick={() => setTab("especialistas")}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
              tab === "especialistas"
                ? "bg-plum text-paper"
                : "bg-card border border-line text-body"
            }`}
          >
            <Users className="w-4 h-4" />
            Especialistas y Permisos
          </button>
          <button
            type="button"
            onClick={() => setTab("config")}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
              tab === "config"
                ? "bg-plum text-paper"
                : "bg-card border border-line text-body"
            }`}
          >
            <Settings className="w-4 h-4" />
            Configuración
          </button>
        </div>
      </div>

      {/* Franja Resumen de Catálogos y Equipo (doble marco champagne) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#ddd0bc] bg-[#fffdfb] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#6d5966]">
              Servicios Activos
            </div>
            <div className="font-display text-2xl text-ink tabular-nums mt-0.5">
              {services.length}
            </div>
          </div>
        </div>
        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#cddbeb] bg-gradient-to-br from-[#f9fbfe] to-[#eef4fb] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#355c82]">
              Especialistas
            </div>
            <div className="font-display text-2xl text-ink tabular-nums mt-0.5">
              {specialists.length}
            </div>
          </div>
        </div>
        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#f5b8b8] bg-gradient-to-br from-[#fff6f6] to-[#feecec] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#b91c1c]">
              Bloqueos Vigentes
            </div>
            <div className="font-display text-2xl text-[#b91c1c] tabular-nums mt-0.5">
              {blocks.length}
            </div>
          </div>
        </div>
        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#bfe3cc] bg-gradient-to-br from-[#f6fcf8] to-[#e6f6ec] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#15803d]">
              Adelanto Referencial
            </div>
            <div className="font-display text-2xl text-[#15803d] tabular-nums mt-0.5">
              {formatSoles(salonConfig?.reference_advance_cents ?? 1000)}
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <ToastBanner
          type={feedback.type}
          text={feedback.text}
          onClose={() => setFeedback(null)}
        />
      )}

      {tab === "servicios" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {isAdminRole(userRole) && (
            <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft h-fit">
            <form
              onSubmit={handleSaveService}
              className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#e5dac9] pb-2.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                  {editingServiceId ? (
                    <Pencil className="w-4 h-4 text-plum" />
                  ) : (
                    <Plus className="w-4 h-4 text-plum" />
                  )}
                  {editingServiceId ? "Editando Servicio" : "Agregar Servicio (3 Niveles)"}
                </h2>
                {editingServiceId && (
                  <button
                    type="button"
                    onClick={cancelEditService}
                    className="text-[11px] text-rose-700 hover:underline cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
              </div>
              <div>
                <label className="text-xs text-sub block mb-1">
                  Nivel 1 &amp; 2: Unidad y Categoría
                </label>
                <select
                  value={srvCatId}
                  onChange={(e) => {
                    setSrvCatId(e.target.value);
                    setSrvSubId("");
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      [{c.business_unit === "micropigmentacion" ? "MICRO" : "SALÓN & SPA"}] {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs text-sub block mb-1">
                  Nivel 3: Subcategoría{" "}
                  {selectedCategory?.business_unit === "micropigmentacion"
                    ? "(Obligatoria)"
                    : "(Opcional)"}
                </label>
                <select
                  required={selectedCategory?.business_unit === "micropigmentacion"}
                  value={srvSubId}
                  onChange={(e) => setSrvSubId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                >
                  <option value="">-- Ninguna / General --</option>
                  {availableSubs.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs text-sub block mb-1">Nombre del servicio</label>
                <input
                  type="text"
                  required
                  value={srvName}
                  onChange={(e) => setSrvName(e.target.value)}
                  placeholder="Ej. Extensiones Clásicas Pelo a Pelo"
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs text-sub block mb-1">Precio (S/)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    required
                    value={srvPrice}
                    onChange={(e) => setSrvPrice(e.target.value)}
                    placeholder="Ej. 50"
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs text-sub block mb-1">Duración (min)</label>
                  <input
                    type="number"
                    min="5"
                    step="5"
                    required
                    value={srvDuration}
                    onChange={(e) => setSrvDuration(e.target.value)}
                    placeholder="60"
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink tabular-nums"
                  />
                </div>
              </div>

              {selectedCategory?.business_unit !== "micropigmentacion" && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs text-sub block mb-1">Tipo comisión</label>
                    <select
                      value={srvCommType}
                      onChange={(e) => setSrvCommType(e.target.value as "percent" | "fixed")}
                      className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                    >
                      <option value="percent">% Comisión</option>
                      <option value="fixed">Monto Fijo S/</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-sub block mb-1">
                      {srvCommType === "percent" ? "Porcentaje (%)" : "Monto fijo (S/)"}
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={srvCommVal}
                      onChange={(e) => setSrvCommVal(e.target.value)}
                      placeholder="35"
                      className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink tabular-nums"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer shadow-soft"
              >
                {editingServiceId ? "Actualizar Servicio" : "Guardar Servicio"}
              </button>
            </form>
            </div>
          )}

          <div
            className={`${
              isAdminRole(userRole) ? "lg:col-span-2" : "lg:col-span-3"
            } p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft`}
          >
            <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-3.5 overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink">
                  Catálogo Activo ({filteredServices.length} servicios)
                </h2>
                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-sub absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={srvSearch}
                    onChange={(e) => setSrvSearch(e.target.value)}
                    placeholder="Buscar servicio..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-paper border border-line text-xs text-ink outline-none focus:border-plum"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "todos", label: "Todos" },
                  { id: "salon_spa", label: "Salón & Spa" },
                  { id: "micropigmentacion", label: "Micropigmentación" },
                  ...categories.map((c) => ({ id: c.id, label: c.name })),
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSrvFilter(p.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                      srvFilter === p.id
                        ? "bg-plum text-paper shadow-soft"
                        : "bg-paper border border-line text-body hover:text-plum"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <table className="w-full text-left text-xs border-separate border-spacing-x-0">
                <thead>
                  <tr className="border-b border-[#e5dac9] text-sub">
                    <th className="py-2.5 pr-4 whitespace-nowrap">Unidad / Categoría</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Subcategoría</th>
                    <th className="py-2.5 px-3">Servicio</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Duración</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Comisión</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Precio</th>
                    {isAdminRole(userRole) && (
                      <th className="py-2.5 pl-2 text-right whitespace-nowrap">Acción</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ece3d9]">
                  {filteredServices.map((s) => {
                    const vis = getCategoryVisual(s.category_name);
                    return (
                      <tr key={s.id} className="hover:bg-[#faf6f2]/80 transition-colors">
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${vis.badge}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${vis.dot}`} />
                            {s.category_name}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-sub">{s.subcategory_name || "—"}</td>
                        <td className="py-3 px-3 font-medium text-ink">{s.name}</td>
                        <td className="py-3 px-3 text-right text-body tabular-nums whitespace-nowrap">
                          {s.duration_minutes}m
                        </td>
                        <td className="py-3 px-3 text-right text-sub tabular-nums whitespace-nowrap">
                          {s.business_unit === "micropigmentacion"
                            ? "0% (Dueña)"
                            : s.commission_type === "fixed"
                              ? formatSoles(s.commission_value)
                              : `${s.commission_value}%`}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-plum tabular-nums whitespace-nowrap">
                          {formatSoles(s.price_cents)}
                        </td>
                        {isAdminRole(userRole) && (
                          <td className="py-3 pl-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => startEditService(s)}
                              className="px-2.5 py-1 rounded-lg bg-paper border border-line hover:border-plum hover:text-plum text-body text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Editar</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "especialistas" && (
        <div className="space-y-6">
          {/* Tablero Vertical de Fichas de Personal */}
          <SpecialistCardsBoard
            specialists={allSpecialists}
            skills={skills}
            categories={categories}
            isAdmin={isAdminRole(userRole)}
            editingId={editingEspId}
            onEdit={startEditSpecialist}
            onGivePermission={handleGivePermissionShortcut}
            onToggleActive={handleToggleSpecialist}
            onDelete={handleDeleteSpecialist}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {isAdminRole(userRole) && (
              <form
                id="specialist-form-card"
                onSubmit={handleSaveSpecialist}
                className="bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink">
                    {editingEspId ? "Editar Ficha de Especialista" : "Nueva Especialista (Sin Login)"}
                  </h2>
                  {editingEspId && (
                    <button
                      type="button"
                      onClick={resetSpecialistForm}
                      className="text-[11px] text-sub hover:text-plum underline cursor-pointer"
                    >
                      Cancelar edición
                    </button>
                  )}
                </div>

                {/* Foto de perfil opcional (R2 WebP 400x400) */}
                <div className="flex items-center gap-3 p-3 rounded-xl bg-paper/75 border border-line">
                  <div className="w-14 h-14 rounded-full overflow-hidden border border-[#c9b496] bg-[#faf8f5] shrink-0 flex items-center justify-center">
                    {espPhotoPreview || (!espRemovePhoto && espExistingPhoto) ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={espPhotoPreview || espExistingPhoto || ""}
                        alt="Vista previa"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src="/images/belbrows-logo-plum.png"
                        alt="Bel Brows"
                        className="w-10 h-10 object-contain"
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="text-[11px] font-medium text-ink">Foto de perfil (opcional)</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card hover:bg-lilac border border-line-strong text-[11px] text-plum font-medium cursor-pointer">
                        <Camera className="w-3 h-3" />
                        <span>Subir foto</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleSelectSpecialistPhoto}
                          className="hidden"
                        />
                      </label>
                      {(espPhotoPreview || (!espRemovePhoto && espExistingPhoto)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEspPhotoFile(null);
                            setEspPhotoPreview(null);
                            setEspRemovePhoto(true);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[11px] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Quitar</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-sub block mb-1">Nombre completo</label>
                  <input
                    type="text"
                    required
                    value={espName}
                    onChange={(e) => setEspName(e.target.value)}
                    placeholder="Ej. María Gómez"
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] text-sub block mb-1">Especialidad</label>
                    <input
                      type="text"
                      required
                      value={espSpecialty}
                      onChange={(e) => setEspSpecialty(e.target.value)}
                      placeholder="Pestañas & Spa"
                      className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-sub block mb-1">Celular (9 dígitos)</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={9}
                      pattern="[0-9]{9}"
                      value={espPhone}
                      onChange={(e) => setEspPhone(e.target.value.replace(/\D/g, "").slice(0, 9))}
                      placeholder="Ej. 987654321"
                      className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] text-sub block mb-1">DNI (8 dígitos, opcional)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      pattern="[0-9]{8}"
                      value={espDni}
                      onChange={(e) => setEspDni(e.target.value.replace(/\D/g, "").slice(0, 8))}
                      placeholder="Ej. 72345678"
                      className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-sub block mb-1">Correo (opcional)</label>
                    <input
                      type="email"
                      value={espEmail}
                      onChange={(e) => setEspEmail(e.target.value)}
                      placeholder="Ej. maria@belbrows.pe"
                      className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] text-sub block mb-1">Orden de rotación en agenda</label>
                  <input
                    type="number"
                    min="0"
                    value={espRotation}
                    onChange={(e) => setEspRotation(e.target.value)}
                    placeholder="1"
                    className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink tabular-nums"
                  />
                </div>
              <div className="space-y-1.5">
                <div className="text-xs text-sub">Habilidades por Categoría:</div>
                <div className="flex flex-wrap gap-2">
                  {categories.map((c) => {
                    const checked = espCatIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setEspCatIds((prev) =>
                            checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs cursor-pointer ${
                          checked
                            ? "bg-plum text-paper font-medium"
                            : "bg-paper border border-line text-body"
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer"
                >
                  {editingEspId ? "Guardar Cambios" : "Registrar Especialista y Generar QR"}
                </button>
                {editingEspId && (
                  <button
                    type="button"
                    onClick={resetSpecialistForm}
                    className="px-4 py-2.5 rounded-xl bg-paper border border-line hover:border-line-strong text-body text-xs font-medium cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          )}

          {/* Bloqueos y Permisos Largos */}
          <form
            id="specialist-permission-card"
            onSubmit={handleCreateBlock}
            className="bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft"
          >
            <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink flex items-center gap-2">
              <CalendarOff className="w-4 h-4 text-rose-600" />
              Permisos Largos / Bloqueos de Agenda (1–2 Semanas)
            </h2>
            <div>
              <label className="text-[11px] text-sub block mb-1">Especialista</label>
              <select
                required
                value={blkSpecId}
                onChange={(e) => setBlkSpecId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              >
                {specialists.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-sub block mb-1">Fecha Inicio</label>
                <input
                  type="date"
                  required
                  value={blkStart}
                  onChange={(e) => setBlkStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                />
              </div>
              <div>
                <label className="text-[11px] text-sub block mb-1">Fecha Fin</label>
                <input
                  type="date"
                  required
                  value={blkEnd}
                  onChange={(e) => setBlkEnd(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                />
              </div>
            </div>
            <input
              type="text"
              required
              value={blkReason}
              onChange={(e) => setBlkReason(e.target.value)}
              placeholder="Motivo (ej. Viaje familiar 10 días / Descanso médico)"
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-card font-medium text-xs cursor-pointer"
            >
              Bloquear Agenda en Rango
            </button>
          </form>
          </div>

          {/* Bloqueos Activos en Agenda */}
          <div className="bg-card border border-line rounded-2xl p-5 space-y-2 shadow-soft">
            <h3 className="text-[10px] font-medium uppercase tracking-[0.22em] text-sub">
              Bloqueos Activos ({blocks.length})
            </h3>
              {blocks.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-center py-8 px-4 rounded-xl bg-paper/60 border border-dashed border-line gap-2">
                  <CalendarOff className="w-5 h-5 text-sub" />
                  <p className="text-xs text-sub">Sin bloqueos activos en agenda.</p>
                </div>
              ) : (
                blocks.map((b) => (
                  <div
                    key={b.id}
                    className="p-3 rounded-xl bg-paper border border-rose-100 text-xs flex justify-between items-center"
                  >
                    <div>
                      <div className="font-medium text-ink">{b.specialist_name}</div>
                      <div className="text-rose-700">
                        {b.start_date} al {b.end_date} · {b.reason}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeactivateBlock(b.id)}
                      className="px-2.5 py-1 rounded-lg bg-line text-body cursor-pointer"
                    >
                      Quitar
                    </button>
                  </div>
                ))
              )}
          </div>
        </div>
      )}

      {tab === "config" && salonConfig && attSettings && (
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
        <form
          onSubmit={handleSaveConfig}
          className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-[#e5dac9] pb-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-plum" />
              Parámetros Globales del Salón (Solo Admin)
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-sub block mb-1">Nombre del Negocio</label>
              <input
                type="text"
                value={cfgName}
                onChange={(e) => setCfgName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink"
              />
            </div>
            <div>
              <label className="text-sub block mb-1">Adelanto Referencial (S/)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={cfgAdvance}
                onChange={(e) => setCfgAdvance(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-paper border border-line space-y-3">
              <div className="font-medium text-plum-soft">Horario Lunes a Sábado</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-sub block mb-1">Hora de entrada</label>
                  <input
                    type="time"
                    value={attSettings.weekday_entry_time}
                    onChange={(e) =>
                      setAttSettings({ ...attSettings, weekday_entry_time: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-card border border-line text-ink tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-sub block mb-1">Hora de salida</label>
                  <input
                    type="time"
                    value={attSettings.weekday_exit_time}
                    onChange={(e) =>
                      setAttSettings({ ...attSettings, weekday_exit_time: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-card border border-line text-ink tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-sub block mb-1">Tolerancia entrada (min)</label>
                  <input
                    type="number"
                    min="0"
                    value={attSettings.weekday_entry_tolerance_min}
                    onChange={(e) =>
                      setAttSettings({
                        ...attSettings,
                        weekday_entry_tolerance_min: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-card border border-line text-ink tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-sub block mb-1">Tolerancia salida (min)</label>
                  <input
                    type="number"
                    min="0"
                    value={attSettings.weekday_exit_tolerance_min}
                    onChange={(e) =>
                      setAttSettings({
                        ...attSettings,
                        weekday_exit_tolerance_min: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-card border border-line text-ink tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-paper border border-line space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-medium text-plum-soft">Horario Domingos</div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Number(attSettings.sunday_enabled ?? 0) === 1}
                  onClick={() =>
                    setAttSettings({
                      ...attSettings,
                      sunday_enabled: Number(attSettings.sunday_enabled ?? 0) === 1 ? 0 : 1,
                    })
                  }
                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                    Number(attSettings.sunday_enabled ?? 0) === 1
                      ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                      : "bg-rose-50 text-rose-700 border-rose-200"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      Number(attSettings.sunday_enabled ?? 0) === 1
                        ? "bg-emerald-500"
                        : "bg-rose-500"
                    }`}
                  />
                  <span>
                    {Number(attSettings.sunday_enabled ?? 0) === 1
                      ? "Habilitado"
                      : "Apagado (Cerrado)"}
                  </span>
                </button>
              </div>
              {Number(attSettings.sunday_enabled ?? 0) === 0 && (
                <p className="text-[11px] text-sub">
                  Los domingos están apagados por defecto. Activa este interruptor cuando decidan atender domingos.
                </p>
              )}
              <div
                className={`grid grid-cols-2 gap-3 transition-opacity ${
                  Number(attSettings.sunday_enabled ?? 0) === 0 ? "opacity-50 pointer-events-none" : ""
                }`}
              >
                <div>
                  <label className="text-[11px] text-sub block mb-1">Hora de entrada</label>
                  <input
                    type="time"
                    value={attSettings.sunday_entry_time}
                    onChange={(e) =>
                      setAttSettings({ ...attSettings, sunday_entry_time: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-card border border-line text-ink tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-sub block mb-1">Hora de salida</label>
                  <input
                    type="time"
                    value={attSettings.sunday_exit_time}
                    onChange={(e) =>
                      setAttSettings({ ...attSettings, sunday_exit_time: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-card border border-line text-ink tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-sub block mb-1">Tolerancia entrada (min)</label>
                  <input
                    type="number"
                    min="0"
                    value={attSettings.sunday_entry_tolerance_min}
                    onChange={(e) =>
                      setAttSettings({
                        ...attSettings,
                        sunday_entry_tolerance_min: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-card border border-line text-ink tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-sub block mb-1">Tolerancia salida (min)</label>
                  <input
                    type="number"
                    min="0"
                    value={attSettings.sunday_exit_tolerance_min}
                    onChange={(e) =>
                      setAttSettings({
                        ...attSettings,
                        sunday_exit_tolerance_min: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-card border border-line text-ink tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-medium text-ink">Corte Diario para Horas Extra Remuneradas</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {bonusSettings.map((b, idx) => (
                <div key={b.day_of_week} className="p-2.5 rounded-xl bg-paper border border-line space-y-1">
                  <div className="font-medium text-plum-soft">{b.day_name}</div>
                  <input
                    type="time"
                    value={b.bonus_start_time}
                    onChange={(e) =>
                      setBonusSettings((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, bonus_start_time: e.target.value } : x
                        )
                      )
                    }
                    className="w-full px-2 py-1 rounded bg-card border border-line text-ink"
                  />
                </div>
              ))}
            </div>
          </div>

          {isAdminRole(userRole) && (
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer"
            >
              Guardar Configuración
            </button>
          )}
        </form>
        </div>
      )}

      {tab === "config" && isAdminRole(userRole) && (
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!resetUserId || resetPassword.length < 8) {
                setFeedback({
                  type: "err",
                  text: "Selecciona la cuenta e ingresa una contraseña de al menos 8 caracteres.",
                });
                return;
              }
              setResetSaving(true);
              setFeedback(null);
              try {
                const res = await fetch("/api/auth/admin-reset-password", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ targetUserId: resetUserId, newPassword: resetPassword }),
                });
                const data = (await res.json()) as { error?: string; targetUsername?: string };
                if (!res.ok) {
                  setFeedback({ type: "err", text: data.error || "No se pudo restablecer la clave." });
                  return;
                }
                setResetPassword("");
                setFeedback({
                  type: "ok",
                  text: `Contraseña restablecida para la cuenta "${data.targetUsername}".`,
                });
              } finally {
                setResetSaving(false);
              }
            }}
            className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#e5dac9] pb-3">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-plum" />
                Acceso de Recepción — Restablecer Contraseña (Solo Admin)
              </h2>
            </div>
            <p className="text-xs text-sub">
              Si cambia el personal de recepción, actualiza aquí su clave de ingreso en 1 clic sin depender de soporte técnico.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs items-end">
              <div>
                <label className="text-sub block mb-1">Cuenta de personal</label>
                <select
                  value={resetUserId}
                  onChange={(e) => setResetUserId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-ink"
                >
                  {staffAccounts.length === 0 ? (
                    <option value="">Sin cuentas de recepción</option>
                  ) : (
                    staffAccounts.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.username})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="text-sub block mb-1">Nueva contraseña (mín. 8 caracteres)</label>
                <div className="relative">
                  <input
                    type={showResetPassword ? "text" : "password"}
                    minLength={8}
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="Ej. Recepcion2026!"
                    className="w-full pl-3 pr-10 py-2 rounded-xl bg-paper border border-line text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((prev) => !prev)}
                    aria-label={showResetPassword ? "Ocultar contraseña" : "Ver contraseña"}
                    title={showResetPassword ? "Ocultar contraseña" : "Ver contraseña"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-mute hover:text-plum transition cursor-pointer"
                  >
                    {showResetPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={resetSaving || staffAccounts.length === 0}
                className="px-4 py-2.5 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-60 text-paper font-medium text-xs cursor-pointer"
              >
                {resetSaving ? "Actualizando..." : "Restablecer Contraseña"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
