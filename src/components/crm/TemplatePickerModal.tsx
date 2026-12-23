"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Image as ImageIcon, Loader2, RefreshCw, Send, Upload, User, X } from "lucide-react";
import { api } from "@/lib/crm/api-client";
import type { ParsedTemplate } from "@/lib/crm/campaigns";

const CONTACT_NAME_TOKEN = "{{contact.name}}";
const INPUT = "w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink";
const BUTTON =
  "px-4 py-2 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer disabled:opacity-50";

async function normalizeImage(file: File): Promise<File> {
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

function initialParamsFor(tpl: ParsedTemplate): string[] {
  return Array.from({ length: tpl.variableCount }, (_, idx) => {
    const num = idx + 1;
    const regex = new RegExp(`(hola|querida|estimada|buen[oa]s?\\s+\\w+)\\s+\\{\\{${num}\\}\\}`, "i");
    return regex.test(tpl.bodyText) ? CONTACT_NAME_TOKEN : "";
  });
}

export function TemplatePickerModal({
  conversationId,
  contactName,
  phone,
  onClose,
  onSent,
}: {
  conversationId: string;
  contactName: string | null;
  phone: string;
  onClose: () => void;
  onSent: () => Promise<void> | void;
}) {
  const [templates, setTemplates] = useState<ParsedTemplate[]>([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [params, setParams] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const firstName = (contactName ?? "").trim().split(/\s+/)[0] || "amiga";
  const selected = templates.find((t) => `${t.name}::${t.language}` === selectedKey) ?? null;

  const clearFile = useCallback(() => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setFile(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<{ templates: ParsedTemplate[] }>("/api/crm/templates");
      const approved = data.templates.filter((t) => t.status === "APPROVED");
      setTemplates(approved);
      if (approved[0]) {
        setSelectedKey(`${approved[0].name}::${approved[0].language}`);
        setParams(initialParamsFor(approved[0]));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las plantillas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      clearFile();
    };
  }, [clearFile, load]);

  const handleFile = async (raw: File) => {
    const f = selected?.headerType === "IMAGE" ? await normalizeImage(raw) : raw;
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return selected?.headerType === "IMAGE" ? URL.createObjectURL(f) : null;
    });
    setFile(f);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || sending) return;
    setSending(true);
    setError("");
    try {
      const form = new FormData();
      form.append("templateName", selected.name);
      form.append("templateLanguage", selected.language);
      form.append("bodyParams", JSON.stringify(params.slice(0, selected.variableCount)));
      if (file) form.append("file", file, file.name);
      const res = await fetch(`/api/crm/conversations/${conversationId}/template`, {
        method: "POST",
        body: form,
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "No se pudo enviar la plantilla.");
      await onSent();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar la plantilla.");
    } finally {
      setSending(false);
    }
  };

  const previewBody = selected
    ? selected.bodyText.replace(/\{\{(\d+)\}\}/g, (_m, nStr) => {
        const raw = params[Number(nStr) - 1] ?? "";
        if (!raw.trim()) return `{{${nStr}}}`;
        return raw.replaceAll(CONTACT_NAME_TOKEN, firstName);
      })
    : "";

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-card border border-line rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="eyebrow">Envío 1 a 1 · Funciona fuera de 24 h</div>
            <h3 className="font-display text-xl text-ink">Enviar plantilla WhatsApp</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={load}
              title="Actualizar plantillas"
              className="p-1.5 rounded-lg border border-line hover:bg-lilac text-sub cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button type="button" aria-label="Cerrar" onClick={onClose} className="text-sub cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-3 py-2 rounded-xl bg-paper border border-line text-xs flex justify-between">
          <span className="text-sub">Destinatario</span>
          <span className="font-medium text-ink">
            {contactName || "Sin nombre"} <span className="text-sub tabular-nums">(+{phone})</span>
          </span>
        </div>

        {error && <div className="text-xs text-rose-700">{error}</div>}

        {loading ? (
          <div className="text-xs text-sub flex items-center gap-2 py-4">
            <Loader2 className="w-4 h-4 animate-spin text-plum" /> Cargando plantillas aprobadas...
          </div>
        ) : templates.length === 0 ? (
          <div className="text-xs text-sub py-2">
            Aún no hay plantillas aprobadas en tu cuenta de WhatsApp. Cuando Meta apruebe tu plantilla,
            pulsa el botón de actualizar arriba.
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-[11px] text-sub">
              Plantilla aprobada
              <select
                className={`${INPUT} mt-1`}
                value={selectedKey}
                onChange={(e) => {
                  const found = templates.find((t) => `${t.name}::${t.language}` === e.target.value);
                  setSelectedKey(e.target.value);
                  if (found) {
                    setParams(initialParamsFor(found));
                    clearFile();
                  }
                }}
              >
                {templates.map((t) => (
                  <option key={`${t.name}::${t.language}`} value={`${t.name}::${t.language}`}>
                    {t.name} ({t.language} · {t.category})
                  </option>
                ))}
              </select>
            </label>

            {selected &&
              (selected.headerType === "IMAGE" ||
                selected.headerType === "VIDEO" ||
                selected.headerType === "DOCUMENT") && (
                <label className="block text-[11px] text-sub">
                  Archivo de cabecera ({selected.headerType})
                  <div className="mt-1 p-3 rounded-xl bg-paper border border-dashed border-line-strong flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-ink flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-plum shrink-0" />
                      {file ? file.name : "Elige tu flyer o archivo"}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg border border-line bg-card hover:bg-lilac text-plum inline-flex items-center gap-1 cursor-pointer shrink-0">
                      <Upload className="w-3 h-3" /> Subir
                    </span>
                    <input
                      type="file"
                      className="hidden"
                      accept={
                        selected.headerType === "IMAGE"
                          ? "image/*"
                          : selected.headerType === "VIDEO"
                            ? "video/mp4,video/3gpp"
                            : ".pdf,.doc,.docx"
                      }
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) handleFile(f);
                      }}
                    />
                  </div>
                </label>
              )}

            {selected && selected.variableCount > 0 && (
              <div className="space-y-2">
                <div className="eyebrow">Variables</div>
                {Array.from({ length: selected.variableCount }, (_, i) => {
                  const usesName = params[i] === CONTACT_NAME_TOKEN;
                  return (
                    <div key={i} className="flex gap-1.5 items-center">
                      <span className="text-xs font-medium text-plum w-10 shrink-0">{`{{${i + 1}}}`}</span>
                      <input
                        required
                        className={INPUT}
                        disabled={usesName}
                        placeholder={`Texto para {{${i + 1}}}`}
                        value={usesName ? `Nombre: ${firstName}` : (params[i] ?? "")}
                        onChange={(e) => {
                          const next = [...params];
                          next[i] = e.target.value;
                          setParams(next);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...params];
                          next[i] = usesName ? "" : CONTACT_NAME_TOKEN;
                          setParams(next);
                        }}
                        title="Usar nombre del cliente"
                        className={`p-2 rounded-xl border text-xs cursor-pointer shrink-0 ${
                          usesName
                            ? "bg-plum text-paper border-plum"
                            : "border-line text-body hover:bg-lilac"
                        }`}
                      >
                        <User className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {selected && (
              <div className="rounded-xl bg-paper border border-line p-3 space-y-2 text-xs">
                <div className="eyebrow">Vista previa</div>
                {previewUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewUrl}
                    alt="Cabecera"
                    className="max-h-36 rounded-lg object-contain border border-line bg-card"
                  />
                )}
                <div className="whitespace-pre-wrap break-words text-ink">{previewBody}</div>
                {selected.footerText && (
                  <div className="text-[10px] text-mute">{selected.footerText}</div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-line text-xs text-body hover:bg-paper cursor-pointer"
              >
                Cancelar
              </button>
              <button type="submit" disabled={sending} className={`${BUTTON} flex items-center gap-1.5`}>
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {sending ? "Enviando..." : "Enviar plantilla"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
