"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Megaphone,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Upload,
  User,
  Users,
  X,
} from "lucide-react";
import { api } from "@/lib/crm/api-client";
import type {
  CrmCampaignRecipientRow,
  CrmCampaignSummary,
  ParsedTemplate,
} from "@/lib/crm/campaigns";
import type { CrmTag } from "@/lib/crm/contacts";

const CONTACT_NAME_TOKEN = "{{contact.name}}";
const INPUT = "w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink";
const BUTTON =
  "px-4 py-2 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer disabled:opacity-50";

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  APPROVED: { label: "Aprobada", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  PENDING: { label: "En revisión", cls: "bg-apricot-soft text-ink border-line" },
  REJECTED: { label: "Rechazada", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  PAUSED: { label: "Pausada", cls: "bg-paper text-sub border-line" },
};

const DELIVERY_LABELS: Record<string, string> = {
  pending: "Pendiente",
  sending: "Enviando",
  sent: "Enviado",
  delivered: "Entregado",
  read: "Leído",
  failed: "Falló",
  skipped: "Omitido",
};

const formatDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("es-PE", {
        timeZone: "America/Lima",
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

async function normalizeImageForMeta(file: File): Promise<File> {
  const mime = (file.type || "").split(";")[0].toLowerCase();
  if (!mime.startsWith("image/") || mime === "image/jpeg" || mime === "image/png") return file;
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new window.Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("error"));
        el.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
      if (!blob) return file;
      const base = file.name.replace(/\.[^.]+$/, "") || "promo";
      return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return file;
  }
}

/** Detecta automáticamente si una variable parece ser el nombre de la clienta (ej. "Hola {{2}}"). */
function buildInitialParams(tpl: ParsedTemplate): string[] {
  return Array.from({ length: tpl.variableCount }, (_, idx) => {
    const num = idx + 1;
    const regex = new RegExp(`(hola|querida|estimada|buen[oa]s?\\s+\\w+)\\s+\\{\\{${num}\\}\\}`, "i");
    return regex.test(tpl.bodyText) ? CONTACT_NAME_TOKEN : "";
  });
}

function renderFormattedPreview(bodyText: string, params: string[]): string {
  return bodyText.replace(/\{\{(\d+)\}\}/g, (_m, nStr) => {
    const raw = params[Number(nStr) - 1] ?? "";
    if (!raw.trim()) return `{{${nStr}}}`;
    return raw.replaceAll(CONTACT_NAME_TOKEN, "María");
  });
}

export default function CampanasPage() {
  const [templates, setTemplates] = useState<ParsedTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<CrmCampaignSummary[]>([]);
  const [tags, setTags] = useState<CrmTag[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Formulario de nueva campaña
  const [campaignName, setCampaignName] = useState("");
  const [selectedTplKey, setSelectedTplKey] = useState("");
  const [bodyParams, setBodyParams] = useState<string[]>([]);
  const [headerFile, setHeaderFile] = useState<File | null>(null);
  const [headerPreviewUrl, setHeaderPreviewUrl] = useState<string | null>(null);
  const [scope, setScope] = useState<"saved" | "tag" | "all">("saved");
  const [tagId, setTagId] = useState("");
  const [audience, setAudience] = useState<{ eligible: number; optedOut: number } | null>(null);

  // Envío en lotes con progreso en vivo
  const [sendingState, setSendingState] = useState<{
    campaignId: string;
    total: number;
    sent: number;
    failed: number;
    remaining: number;
  } | null>(null);

  // Modal detalle de destinatarios
  const [detail, setDetail] = useState<{
    campaign: { id: string; name: string; template_name: string; body_text: string };
    recipients: CrmCampaignRecipientRow[];
  } | null>(null);

  const builderRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const approvedTemplates = useMemo(
    () => templates.filter((t) => t.status === "APPROVED"),
    [templates]
  );

  const selectedTemplate = useMemo(
    () => approvedTemplates.find((t) => `${t.name}::${t.language}` === selectedTplKey) ?? null,
    [approvedTemplates, selectedTplKey]
  );

  const clearHeaderFile = useCallback(() => {
    setHeaderPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setHeaderFile(null);
  }, []);

  const chooseTemplate = useCallback(
    (tpl: ParsedTemplate, scroll = false) => {
      setSelectedTplKey(`${tpl.name}::${tpl.language}`);
      setBodyParams(buildInitialParams(tpl));
      clearHeaderFile();
      if (scroll) {
        builderRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [clearHeaderFile]
  );

  const loadTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    setError("");
    try {
      const data = await api<{ templates: ParsedTemplate[] }>("/api/crm/templates");
      setTemplates(data.templates);
      const firstApproved = data.templates.find((t) => t.status === "APPROVED");
      if (firstApproved) {
        setSelectedTplKey((prev) => {
          if (prev && data.templates.some((t) => `${t.name}::${t.language}` === prev)) return prev;
          setBodyParams(buildInitialParams(firstApproved));
          return `${firstApproved.name}::${firstApproved.language}`;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las plantillas.");
    } finally {
      setLoadingTemplates(false);
    }
  }, []);

  const loadCampaigns = useCallback(async () => {
    setLoadingCampaigns(true);
    try {
      const data = await api<{ campaigns: CrmCampaignSummary[] }>("/api/crm/campaigns");
      setCampaigns(data.campaigns);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las campañas.");
    } finally {
      setLoadingCampaigns(false);
    }
  }, []);

  useEffect(() => {
    loadTemplates();
    loadCampaigns();
    api<{ tags: CrmTag[] }>("/api/crm/tags")
      .then((d) => setTags(d.tags))
      .catch(() => {});
  }, [loadCampaigns, loadTemplates]);

  useEffect(() => {
    if (scope === "tag" && !tagId) {
      setAudience({ eligible: 0, optedOut: 0 });
      return;
    }
    const q = new URLSearchParams({ preview: "1", scope, tagId: scope === "tag" ? tagId : "" });
    api<{ eligible: number; optedOut: number }>(`/api/crm/campaigns?${q}`)
      .then(setAudience)
      .catch(() => setAudience(null));
  }, [scope, tagId]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const handleSelectHeaderFile = async (raw: File) => {
    setError("");
    const file =
      selectedTemplate?.headerType === "IMAGE" ? await normalizeImageForMeta(raw) : raw;
    setHeaderPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return selectedTemplate?.headerType === "IMAGE" ? URL.createObjectURL(file) : null;
    });
    setHeaderFile(file);
  };

  const runBatches = async (campaignId: string, total: number) => {
    let remaining = total;
    let sent = 0;
    let failed = 0;
    setSendingState({ campaignId, total, sent, failed, remaining });
    try {
      while (remaining > 0) {
        const res = await api<{
          processed: number;
          remaining: number;
          sentCount: number;
          failedCount: number;
          status: string;
        }>(`/api/crm/campaigns/${campaignId}/send-batch`, "POST");
        remaining = res.remaining;
        sent = res.sentCount;
        failed = res.failedCount;
        setSendingState({ campaignId, total, sent, failed, remaining });
        if (res.processed === 0) break;
      }
      await loadCampaigns();
      setNotice(
        `Campaña completada: ${sent} enviado(s)${failed > 0 ? `, ${failed} fallido(s)` : ""}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "El envío se detuvo; puedes reanudarlo.");
      await loadCampaigns();
    } finally {
      setSendingState(null);
    }
  };

  const launchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate || sendingState) return;
    if (!audience || audience.eligible === 0) {
      setError("No hay contactos elegibles en el segmento seleccionado.");
      return;
    }
    if (
      !window.confirm(
        `¿Enviar la campaña "${campaignName}" con la plantilla "${selectedTemplate.name}" a ${audience.eligible} contacto(s)?\n\nRecuerda que Meta cobra cada mensaje de Marketing entregado.`
      )
    ) {
      return;
    }

    setError("");
    const form = new FormData();
    form.append("name", campaignName.trim());
    form.append("templateName", selectedTemplate.name);
    form.append("templateLanguage", selectedTemplate.language);
    form.append("scope", scope);
    if (scope === "tag") form.append("tagId", tagId);
    form.append("bodyParams", JSON.stringify(bodyParams.slice(0, selectedTemplate.variableCount)));
    if (headerFile) form.append("file", headerFile, headerFile.name);

    try {
      setSendingState({
        campaignId: "creating",
        total: audience.eligible,
        sent: 0,
        failed: 0,
        remaining: audience.eligible,
      });
      const res = await fetch("/api/crm/campaigns", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as {
        campaignId?: string;
        totalRecipients?: number;
        error?: string;
      };
      if (!res.ok || !data.campaignId) {
        throw new Error(data.error || "No se pudo crear la campaña.");
      }

      setCampaignName("");
      clearHeaderFile();
      setBodyParams(buildInitialParams(selectedTemplate));
      await loadCampaigns();
      await runBatches(data.campaignId, data.totalRecipients ?? audience.eligible);
    } catch (err) {
      setSendingState(null);
      setError(err instanceof Error ? err.message : "No se pudo lanzar la campaña.");
    }
  };

  const openDetail = async (id: string) => {
    setError("");
    try {
      const data = await api<{
        campaign: { id: string; name: string; template_name: string; body_text: string };
        recipients: CrmCampaignRecipientRow[];
      }>(`/api/crm/campaigns/${id}`);
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir el detalle.");
    }
  };

  const previewText = selectedTemplate
    ? renderFormattedPreview(selectedTemplate.bodyText, bodyParams)
    : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">Promociones WhatsApp · Solo Admin</div>
          <h1 className="font-display text-3xl text-ink">Campañas y Plantillas</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loadingTemplates}
            onClick={loadTemplates}
            className="px-3.5 py-2 rounded-xl border border-line hover:bg-lilac text-body text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingTemplates ? "animate-spin" : ""}`} />
            Sincronizar plantillas
          </button>
          <a
            href="https://business.facebook.com/latest/whatsapp_manager/message_templates/"
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-xl border border-line hover:bg-lilac text-plum text-xs flex items-center gap-1.5"
          >
            Crear en Meta <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {notice && (
        <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs">
          {notice}
        </div>
      )}
      {error && (
        <div className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {error}
        </div>
      )}

      {/* 1. Plantillas sincronizadas desde Meta */}
      <section className="bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft">
        <div className="flex items-center justify-between gap-2">
          <h2 className="eyebrow">Tus plantillas en Meta ({templates.length})</h2>
          <span className="text-[11px] text-sub">
            {approvedTemplates.length} aprobada(s) lista(s) para enviar
          </span>
        </div>

        {loadingTemplates && templates.length === 0 ? (
          <div className="text-xs text-sub">Consultando plantillas en Meta...</div>
        ) : templates.length === 0 ? (
          <div className="text-xs text-sub">
            Aún no se encontraron plantillas en tu cuenta de WhatsApp.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {templates.map((t) => {
              const badge = STATUS_BADGE[t.status] ?? {
                label: t.status,
                cls: "bg-paper text-sub border-line",
              };
              const isSelected = selectedTplKey === `${t.name}::${t.language}`;
              return (
                <article
                  key={`${t.id}-${t.language}`}
                  className={`rounded-xl p-3.5 border text-xs flex flex-col justify-between gap-2.5 ${
                    isSelected ? "bg-lilac/40 border-plum" : "bg-paper border-line"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-ink break-all">{t.name}</span>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] shrink-0 ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1 text-[10px] text-sub">
                      <span className="px-1.5 py-0.5 rounded bg-card border border-line">
                        {t.category}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-card border border-line">
                        {t.language}
                      </span>
                      {t.headerType && (
                        <span className="px-1.5 py-0.5 rounded bg-card border border-line">
                          Cabecera: {t.headerType}
                        </span>
                      )}
                      {t.variableCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-card border border-line">
                          {t.variableCount} variable(s)
                        </span>
                      )}
                    </div>
                    <p className="text-body line-clamp-3 whitespace-pre-wrap">{t.bodyText}</p>
                  </div>

                  {t.status === "APPROVED" && (
                    <button
                      type="button"
                      onClick={() => chooseTemplate(t, true)}
                      className="w-full py-1.5 rounded-lg border border-line bg-card hover:bg-lilac text-plum font-medium text-[11px] cursor-pointer"
                    >
                      {isSelected ? "Seleccionada ✓" : "Usar en campaña"}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Constructor de campaña + Vista previa */}
      <section
        ref={builderRef}
        className="bg-card border border-line rounded-2xl p-5 space-y-4 shadow-soft"
      >
        <div className="flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-plum" />
          <h2 className="font-display text-xl text-ink">Nueva campaña de promoción</h2>
        </div>

        {approvedTemplates.length === 0 ? (
          <div className="text-xs text-sub">
            Cuando Meta apruebe tu plantilla (estado <b>Aprobada</b>), pulsa{" "}
            <b>Sincronizar plantillas</b> arriba para poder lanzar campañas desde aquí.
          </div>
        ) : (
          <div className="grid lg:grid-cols-[1fr_20rem] gap-5 items-start">
            <form onSubmit={launchCampaign} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block text-[11px] text-sub">
                  Nombre de la campaña (uso interno)
                  <input
                    required
                    maxLength={120}
                    className={`${INPUT} mt-1`}
                    placeholder="Ej. Promo Microblading Semana"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                  />
                </label>

                <label className="block text-[11px] text-sub">
                  Plantilla aprobada
                  <select
                    className={`${INPUT} mt-1`}
                    value={selectedTplKey}
                    onChange={(e) => {
                      const found = approvedTemplates.find(
                        (t) => `${t.name}::${t.language}` === e.target.value
                      );
                      if (found) chooseTemplate(found);
                    }}
                  >
                    {approvedTemplates.map((t) => (
                      <option key={`${t.name}::${t.language}`} value={`${t.name}::${t.language}`}>
                        {t.name} ({t.language})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {selectedTemplate &&
                (selectedTemplate.headerType === "IMAGE" ||
                  selectedTemplate.headerType === "VIDEO" ||
                  selectedTemplate.headerType === "DOCUMENT") && (
                  <div className="space-y-1.5">
                    <div className="eyebrow">
                      Archivo de cabecera ({selectedTemplate.headerType})
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      accept={
                        selectedTemplate.headerType === "IMAGE"
                          ? "image/*"
                          : selectedTemplate.headerType === "VIDEO"
                            ? "video/mp4,video/3gpp"
                            : ".pdf,.doc,.docx,.xls,.xlsx"
                      }
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) handleSelectHeaderFile(f);
                      }}
                    />
                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f) handleSelectHeaderFile(f);
                      }}
                      className="p-3.5 rounded-xl bg-paper border border-dashed border-line-strong flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {selectedTemplate.headerType === "IMAGE" ? (
                          <ImageIcon className="w-4 h-4 text-plum shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-plum shrink-0" />
                        )}
                        <span className="truncate text-ink">
                          {headerFile
                            ? headerFile.name
                            : "Arrastra tu flyer aquí o haz clic en Subir archivo"}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {headerFile && (
                          <button
                            type="button"
                            onClick={clearHeaderFile}
                            className="text-rose-700 hover:underline cursor-pointer"
                          >
                            Quitar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-3 py-1.5 rounded-lg border border-line bg-card hover:bg-lilac text-plum flex items-center gap-1 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" /> Subir archivo
                        </button>
                      </div>
                    </div>
                  </div>
                )}

              {selectedTemplate && selectedTemplate.variableCount > 0 && (
                <div className="space-y-2">
                  <div className="eyebrow">Variables del mensaje</div>
                  {Array.from({ length: selectedTemplate.variableCount }, (_, i) => {
                    const usesName = bodyParams[i] === CONTACT_NAME_TOKEN;
                    return (
                      <div key={i} className="flex flex-col sm:flex-row gap-2 sm:items-center">
                        <span className="text-xs font-medium text-plum w-12 shrink-0">
                          {`{{${i + 1}}}`}
                        </span>
                        <input
                          required
                          maxLength={500}
                          className={INPUT}
                          disabled={usesName}
                          placeholder={`Valor para {{${i + 1}}}`}
                          value={usesName ? "Se completará con el nombre de cada clienta" : (bodyParams[i] ?? "")}
                          onChange={(e) => {
                            const next = [...bodyParams];
                            next[i] = e.target.value;
                            setBodyParams(next);
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...bodyParams];
                            next[i] = usesName ? "" : CONTACT_NAME_TOKEN;
                            setBodyParams(next);
                          }}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] flex items-center gap-1 cursor-pointer shrink-0 ${
                            usesName
                              ? "bg-plum text-paper border-plum"
                              : "border-line text-body hover:bg-lilac"
                          }`}
                        >
                          <User className="w-3 h-3" />
                          {usesName ? "Nombre automático ✓" : "Usar nombre"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2">
                <div className="eyebrow">Público destinatario</div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["saved", "Contactos guardados"],
                      ["tag", "Por etiqueta"],
                      ["all", "Todos los contactos"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setScope(val)}
                      className={`px-3 py-1.5 rounded-xl text-xs border cursor-pointer ${
                        scope === val
                          ? "bg-plum text-paper border-plum"
                          : "border-line text-body hover:bg-lilac"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {scope === "tag" && (
                  <select
                    required
                    className={`${INPUT} max-w-xs`}
                    value={tagId}
                    onChange={(e) => setTagId(e.target.value)}
                  >
                    <option value="">Elige una etiqueta...</option>
                    {tags.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}

                {audience && (
                  <div className="p-3 rounded-xl bg-paper border border-line text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-ink font-medium">
                      <Users className="w-4 h-4 text-plum" />
                      Recibirán esta campaña: {audience.eligible} contacto(s)
                    </span>
                    {audience.optedOut > 0 && (
                      <span className="text-sub">
                        {audience.optedOut} excluido(s) por baja (SALIR)
                      </span>
                    )}
                  </div>
                )}

                {audience && audience.eligible > 250 && (
                  <div className="text-[11px] text-rose-700">
                    Aviso: este segmento supera los 250 destinatarios/24 h de tu límite actual sin verificación.
                  </div>
                )}
              </div>

              {sendingState && (
                <div className="p-3 rounded-xl bg-lilac/60 border border-line space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-ink font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-plum" />
                      Enviando campaña en lotes seguros...
                    </span>
                    <span>
                      {sendingState.sent + sendingState.failed} / {sendingState.total}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-card overflow-hidden">
                    <div
                      className="h-full bg-plum transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            ((sendingState.sent + sendingState.failed) /
                              Math.max(1, sendingState.total)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <button
                  type="submit"
                  disabled={
                    Boolean(sendingState) ||
                    !selectedTemplate ||
                    !campaignName.trim() ||
                    !audience ||
                    audience.eligible === 0
                  }
                  className={`${BUTTON} flex items-center gap-2`}
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingState ? "Enviando..." : "Lanzar campaña ahora"}
                </button>
                {!sendingState && (!campaignName.trim() || !audience || audience.eligible === 0) && (
                  <p className="text-[11px] text-sub">
                    {!campaignName.trim()
                      ? "Completa el nombre de la campaña para habilitar el envío."
                      : "Selecciona un público con al menos 1 contacto elegible."}
                  </p>
                )}
              </div>
            </form>

            {/* Vista previa estilo burbuja de WhatsApp */}
            <aside className="rounded-2xl bg-emerald-50/60 border border-emerald-200/70 p-4 space-y-2.5">
              <div className="eyebrow flex items-center gap-1.5 text-emerald-800">
                <Sparkles className="w-3 h-3" /> Vista previa WhatsApp
              </div>
              {selectedTemplate && (
                <div className="rounded-2xl rounded-tl-sm bg-card border border-line overflow-hidden shadow-soft text-xs">
                  {selectedTemplate.headerType === "IMAGE" && (
                    <div className="relative bg-lilac/50 h-40 flex items-center justify-center overflow-hidden">
                      {headerPreviewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={headerPreviewUrl}
                          alt="Flyer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src="/images/campaign-flyer-sample.jpg"
                            alt="Ejemplo visual de flyer BelBrows"
                            loading="lazy"
                            className="w-full h-full object-cover opacity-80"
                          />
                          <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-full bg-card/90 border border-line text-[10px] font-medium text-plum flex items-center gap-1 shadow-soft">
                            <ImageIcon className="w-3 h-3" /> Sube tu flyer
                          </span>
                        </>
                      )}
                    </div>
                  )}
                  <div className="p-3 space-y-1.5">
                    {selectedTemplate.headerText && (
                      <div className="font-semibold text-ink">{selectedTemplate.headerText}</div>
                    )}
                    <div className="whitespace-pre-wrap break-words text-ink">{previewText}</div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] text-mute">
                        {selectedTemplate.footerText || ""}
                      </span>
                      <span className="text-[10px] text-emerald-700 tabular-nums shrink-0">
                        12:00 ✓✓
                      </span>
                    </div>
                  </div>
                  {selectedTemplate.buttons.length > 0 && (
                    <div className="border-t border-line divide-y divide-line">
                      {selectedTemplate.buttons.map((b, idx) => (
                        <div
                          key={idx}
                          className="py-2 text-center text-plum font-medium text-[11px]"
                        >
                          {b.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </aside>
          </div>
        )}
      </section>

      {/* 3. Historial y métricas */}
      <section className="bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft">
        <div className="flex items-center justify-between gap-2">
          <h2 className="eyebrow">Historial de campañas ({campaigns.length})</h2>
          <button
            type="button"
            onClick={loadCampaigns}
            className="text-xs text-plum hover:underline cursor-pointer"
          >
            Actualizar métricas
          </button>
        </div>

        {loadingCampaigns && campaigns.length === 0 ? (
          <div className="text-xs text-sub">Cargando campañas...</div>
        ) : campaigns.length === 0 ? (
          <div className="text-xs text-sub">Todavía no has enviado ninguna campaña.</div>
        ) : (
          <div className="space-y-2.5">
            {campaigns.map((c) => (
              <div
                key={c.id}
                className="p-4 rounded-xl bg-paper border border-line flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{c.name}</span>
                    <span className="px-2 py-0.5 rounded bg-lilac text-plum text-[10px]">
                      {c.template_name}
                    </span>
                    <span className="text-[10px] text-sub">
                      {c.target_scope === "tag"
                        ? `Etiqueta: ${c.target_tag_name ?? "—"}`
                        : c.target_scope === "all"
                          ? "Todos los contactos"
                          : "Contactos guardados"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-sub">
                    <span>Total: <b className="text-ink">{c.total_recipients}</b></span>
                    <span>Enviados: <b className="text-ink">{c.sent_count}</b></span>
                    <span>Entregados: <b className="text-emerald-700">{c.delivered_count}</b></span>
                    <span>Leídos: <b className="text-plum">{c.read_count}</b></span>
                    {c.failed_count > 0 && (
                      <span>Fallidos: <b className="text-rose-700">{c.failed_count}</b></span>
                    )}
                    {c.pending_count > 0 && (
                      <span>Pendientes: <b className="text-ink">{c.pending_count}</b></span>
                    )}
                  </div>
                  <div className="text-[10px] text-mute">{formatDate(c.created_at)}</div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {c.pending_count > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(sendingState)}
                      onClick={() => runBatches(c.id, c.total_recipients)}
                      className={`${BUTTON} py-1.5 px-3 flex items-center gap-1`}
                    >
                      <Play className="w-3 h-3" /> Continuar ({c.pending_count})
                    </button>
                  )}
                  {c.pending_count === 0 && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 text-[11px]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Completada
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => openDetail(c.id)}
                    className="px-3 py-1.5 rounded-xl border border-line bg-card hover:bg-lilac text-body flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" /> Detalle
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {detail && (
        <div
          className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDetail(null)}
        >
          <div
            className="bg-card border border-line rounded-3xl max-w-xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-float"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-line flex items-center justify-between gap-2">
              <div>
                <div className="eyebrow">{detail.campaign.template_name}</div>
                <h3 className="font-display text-xl text-ink">{detail.campaign.name}</h3>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setDetail(null)}
                className="text-sub cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2">
              {detail.recipients.map((r) => {
                const st = r.delivery_status || r.status;
                return (
                  <div
                    key={r.id}
                    className="p-2.5 rounded-xl bg-paper border border-line flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-medium text-ink">{r.contact_name || "Sin nombre"}</span>
                      <span className="text-sub ml-2 tabular-nums">+{r.phone}</span>
                      {r.error_text && (
                        <div className="text-[10px] text-rose-700 mt-0.5">{r.error_text}</div>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] ${
                        st === "read"
                          ? "bg-lilac text-plum"
                          : st === "delivered"
                            ? "bg-emerald-50 text-emerald-700"
                            : st === "failed"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-card text-sub border border-line"
                      }`}
                    >
                      {DELIVERY_LABELS[st] ?? st}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
