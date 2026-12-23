"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  FileText,
  Film,
  HardDrive,
  Image as ImageIcon,
  Mic,
  RefreshCw,
  Search,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/lib/crm/api-client";
import type { StorageConversationGroup, StorageMediaItem } from "@/lib/crm/media";

const INPUT = "w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink";

const TYPE_FILTERS = [
  ["all", "Todos"],
  ["image", "Imágenes"],
  ["audio", "Audios"],
  ["sticker", "Stickers"],
  ["video", "Videos"],
  ["document", "Documentos"],
] as const;

const TYPE_LABELS: Record<string, string> = {
  image: "Imagen",
  audio: "Audio",
  sticker: "Sticker",
  video: "Video",
  document: "Documento",
};

const formatBytes = (bytes: number | null | undefined) => {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("es-PE", {
    timeZone: "America/Lima",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function ArchivosCrmPage() {
  const [groups, setGroups] = useState<StorageConversationGroup[]>([]);
  const [totalFiles, setTotalFiles] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<{
        totalFiles: number;
        totalBytes: number;
        conversations: StorageConversationGroup[];
      }>("/api/crm/storage");
      setTotalFiles(data.totalFiles);
      setTotalBytes(data.totalBytes);
      setGroups(data.conversations);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el almacenamiento.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups
      .map((g) => {
        const chatMatches =
          !q || (g.name ?? "").toLowerCase().includes(q) || g.phone.includes(q);
        const files = g.files.filter((f) => {
          const typeOk = typeFilter === "all" || f.content_type === typeFilter;
          if (!typeOk) return false;
          if (chatMatches) return true;
          return (
            (f.media_filename ?? "").toLowerCase().includes(q) ||
            (f.content_text ?? "").toLowerCase().includes(q)
          );
        });
        return {
          ...g,
          files,
          filteredBytes: files.reduce((sum, f) => sum + (f.media_size ?? 0), 0),
        };
      })
      .filter((g) => g.files.length > 0);
  }, [groups, search, typeFilter]);

  const deleteFile = async (file: StorageMediaItem) => {
    if (
      !window.confirm(
        `¿Eliminar "${file.media_filename || TYPE_LABELS[file.content_type] || "este archivo"}" del chat y de Cloudflare R2?`
      )
    ) {
      return;
    }
    setBusyId(file.id);
    setError("");
    try {
      const res = await api<{ freedBytes: number }>(`/api/crm/messages/${file.id}/media`, "DELETE");
      await load();
      setNotice(
        `Archivo eliminado del almacenamiento R2 (${formatBytes(res.freedBytes)} liberados).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el archivo.");
    } finally {
      setBusyId(null);
    }
  };

  const clearChat = async (group: StorageConversationGroup) => {
    if (
      !window.confirm(
        `¿Eliminar TODOS los ${group.file_count} archivo(s) del chat de ${group.name || `+${group.phone}`} en Cloudflare R2?\n\nLos mensajes de texto del chat se conservarán.`
      )
    ) {
      return;
    }
    setBusyId(group.conversation_id);
    setError("");
    try {
      const res = await api<{ deletedFiles: number; freedBytes: number }>(
        `/api/crm/conversations/${group.conversation_id}/media`,
        "DELETE"
      );
      await load();
      setNotice(
        `Se eliminaron ${res.deletedFiles} archivo(s) de Cloudflare R2 (${formatBytes(res.freedBytes)} liberados).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron eliminar los archivos.");
    } finally {
      setBusyId(null);
    }
  };

  const renderIcon = (type: string) => {
    if (type === "image") return <ImageIcon className="w-4 h-4 text-plum" />;
    if (type === "audio") return <Mic className="w-4 h-4 text-plum" />;
    if (type === "sticker") return <Smile className="w-4 h-4 text-plum" />;
    if (type === "video") return <Film className="w-4 h-4 text-plum" />;
    return <FileText className="w-4 h-4 text-plum" />;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">Almacenamiento R2 · Solo Admin</div>
          <h1 className="font-display text-3xl text-ink">Archivos por chat</h1>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={load}
          className="px-3.5 py-2 rounded-xl border border-line hover:bg-lilac text-body text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Actualizar
        </button>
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-card border border-line rounded-2xl p-4 shadow-soft">
          <div className="eyebrow">Archivos activos</div>
          <div className="font-display text-2xl text-ink mt-1">{totalFiles}</div>
        </div>
        <div className="bg-card border border-line rounded-2xl p-4 shadow-soft">
          <div className="eyebrow flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5" /> Espacio en R2
          </div>
          <div className="font-display text-2xl text-ink mt-1">{formatBytes(totalBytes)}</div>
        </div>
        <div className="bg-card border border-line rounded-2xl p-4 shadow-soft">
          <div className="eyebrow">Chats con archivos</div>
          <div className="font-display text-2xl text-ink mt-1">{groups.length}</div>
        </div>
      </div>

      <div className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-soft">
        <div className="flex flex-col sm:flex-row gap-2">
          <label className="relative flex-1">
            <Search className="w-4 h-4 text-mute absolute left-3 top-2" />
            <input
              className={`${INPUT} pl-9`}
              placeholder="Buscar por cliente, teléfono o nombre de archivo"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {TYPE_FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTypeFilter(key)}
                className={`px-3 py-1.5 rounded-xl text-xs border cursor-pointer ${
                  typeFilter === key
                    ? "bg-plum text-paper border-plum"
                    : "border-line text-sub hover:bg-lilac"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && groups.length === 0 && (
        <div className="text-xs text-sub">Cargando archivos del almacenamiento...</div>
      )}

      {!loading && !error && filteredGroups.length === 0 && (
        <div className="bg-card border border-dashed border-line rounded-2xl py-12 px-6 text-center shadow-soft space-y-2">
          <div className="w-10 h-10 rounded-full bg-lilac text-plum mx-auto flex items-center justify-center">
            {renderIcon(typeFilter === "all" ? "image" : typeFilter)}
          </div>
          <div className="text-sm font-medium text-ink">Sin archivos multimedia con estos filtros</div>
          <p className="text-xs text-sub max-w-md mx-auto">
            Las fotos, audios, videos y PDFs que envíes o recibas en la Bandeja de WhatsApp aparecerán agrupados aquí para gestionar tu espacio en R2.
          </p>
        </div>
      )}

      <div className="space-y-4">
        {filteredGroups.map((group) => (
          <section
            key={group.conversation_id}
            className="bg-card border border-line rounded-2xl p-5 space-y-4 shadow-soft"
          >
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
              <div>
                <h2 className="font-medium text-sm text-ink">
                  {group.name || "Sin nombre"}{" "}
                  <span className="text-sub font-normal tabular-nums ml-1">+{group.phone}</span>
                </h2>
                <div className="text-xs text-sub mt-0.5">
                  {group.files.length} archivo(s) · {formatBytes(group.filteredBytes)}
                </div>
              </div>
              <button
                type="button"
                disabled={busyId === group.conversation_id}
                onClick={() => clearChat(group)}
                className="px-3.5 py-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {busyId === group.conversation_id
                  ? "Eliminando..."
                  : `Vaciar todos (${group.file_count})`}
              </button>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {group.files.map((file) => {
                const url = `/api/crm/messages/${file.id}/media`;
                const isVisual = file.content_type === "image" || file.content_type === "sticker";
                return (
                  <article
                    key={file.id}
                    className="rounded-xl bg-paper border border-line p-3 flex flex-col justify-between gap-2.5 text-xs"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-ink font-medium">
                          {renderIcon(file.content_type)}
                          {TYPE_LABELS[file.content_type] ?? file.content_type}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-lilac text-plum text-[10px]">
                          {file.in_r2 ? "R2" : "Meta"}
                        </span>
                      </div>

                      {isVisual && (
                        <button
                          type="button"
                          onClick={() =>
                            setLightbox({
                              url,
                              title:
                                file.media_filename ||
                                file.content_text ||
                                TYPE_LABELS[file.content_type] ||
                                "Archivo",
                            })
                          }
                          className="w-full h-36 rounded-lg overflow-hidden bg-card border border-line flex items-center justify-center cursor-pointer"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={url}
                            alt={file.media_filename || "Vista previa"}
                            loading="lazy"
                            className="max-h-full max-w-full object-contain"
                          />
                        </button>
                      )}

                      {file.content_type === "audio" && (
                        <audio controls preload="none" src={url} className="w-full h-9" />
                      )}

                      {file.content_type === "video" && (
                        <video
                          controls
                          preload="metadata"
                          src={url}
                          className="w-full max-h-36 rounded-lg bg-ink/10"
                        />
                      )}

                      <div className="truncate text-ink" title={file.media_filename || file.content_text || ""}>
                        {file.media_filename || file.content_text || "Sin nombre"}
                      </div>
                      <div className="text-[10px] text-mute">
                        {formatDate(file.created_at)}
                        {file.media_size ? ` · ${formatBytes(file.media_size)}` : ""}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                      <a
                        href={`${url}?download=1`}
                        className="inline-flex items-center gap-1 text-plum hover:underline"
                      >
                        <Download className="w-3.5 h-3.5" /> Descargar
                      </a>
                      <button
                        type="button"
                        disabled={busyId === file.id}
                        onClick={() => deleteFile(file)}
                        className="inline-flex items-center gap-1 text-rose-700 hover:underline cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {busyId === file.id ? "Borrando..." : "Eliminar"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            className="bg-card border border-line rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-float"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-ink">{lightbox.title}</span>
              <div className="flex items-center gap-3">
                <a
                  href={`${lightbox.url}?download=1`}
                  className="inline-flex items-center gap-1 text-plum hover:underline"
                >
                  <Download className="w-3.5 h-3.5" /> Descargar
                </a>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setLightbox(null)}
                  className="text-sub cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 flex items-center justify-center overflow-auto bg-paper">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.url}
                alt={lightbox.title}
                className="max-h-[75vh] max-w-full object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
