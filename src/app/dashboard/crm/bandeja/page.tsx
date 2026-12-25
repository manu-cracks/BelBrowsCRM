"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ChevronUp,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { TemplatePickerModal } from "@/components/crm/TemplatePickerModal";
import { api } from "@/lib/crm/api-client";
import type { CrmNote, CrmTag } from "@/lib/crm/contacts";
import type { CrmConversation, CrmMessage } from "@/lib/crm/inbox";
import {
  convertAudioToOggOpus,
  startOggVoiceCapture,
  type VoiceCaptureSession,
} from "@/lib/crm/voice-recorder";

const POLL_MS = 5000;
const CONV_PAGE_SIZE = 40;
const MSG_PAGE_SIZE = 40;
const TYPING_THROTTLE_MS = 20000;

const INPUT = "w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink";
const BUTTON =
  "px-4 py-2 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer disabled:opacity-50";

const FALLBACK_LABELS = new Set([
  "📷 Imagen",
  "🎬 Video",
  "🎤 Audio",
  "📄 Documento",
  "Sticker",
]);

const time = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("es-PE", {
        timeZone: "America/Lima",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

const formatBytes = (bytes: number | null | undefined) => {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatDuration = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
};

const STATUS: Record<string, string> = {
  sending: "Enviando",
  sent: "Enviado",
  delivered: "Entregado",
  read: "Leído",
  failed: "Falló",
};

interface ThreadCacheEntry {
  messages: CrmMessage[];
  hasMore: boolean;
  mediaCount: number;
  conversation?: CrmConversation;
}

interface PendingAttachment {
  file: File;
  kind: "image" | "audio" | "video" | "document";
  previewUrl: string | null;
  voice: boolean;
}

interface ContactFormState {
  contactId: string;
  phone: string;
  name: string;
  email: string;
  company: string;
  tagIds: string[];
  isSaved: boolean;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

function areMessagesEqual(a: CrmMessage[], b: CrmMessage[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.status !== y.status ||
      x.error_text !== y.error_text ||
      x.has_media !== y.has_media ||
      x.media_deleted !== y.media_deleted ||
      x.media_size !== y.media_size ||
      x.content_text !== y.content_text
    ) {
      return false;
    }
  }
  return true;
}

/** Fusiona la última ventana recibida conservando mensajes anteriores ya cargados en caché. */
function mergeLatestMessages(existing: CrmMessage[], incoming: CrmMessage[]): CrmMessage[] {
  if (existing.length === 0) return incoming;
  const byId = new Map<string, CrmMessage>();
  for (const m of existing) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  const merged = Array.from(byId.values()).sort((a, b) =>
    a.created_at === b.created_at ? a.id.localeCompare(b.id) : a.created_at.localeCompare(b.created_at)
  );
  return areMessagesEqual(existing, merged) ? existing : merged;
}

function prependOlderMessages(existing: CrmMessage[], older: CrmMessage[]): CrmMessage[] {
  if (older.length === 0) return existing;
  const byId = new Map<string, CrmMessage>();
  for (const m of older) byId.set(m.id, m);
  for (const m of existing) byId.set(m.id, m);
  const merged = Array.from(byId.values()).sort((a, b) =>
    a.created_at === b.created_at ? a.id.localeCompare(b.id) : a.created_at.localeCompare(b.created_at)
  );
  return areMessagesEqual(existing, merged) ? existing : merged;
}

/** Convierte imágenes WebP/BMP/GIF a JPEG en el navegador para compatibilidad total con Meta WhatsApp. */
async function normalizeImageIfNeeded(file: File): Promise<File> {
  const mime = (file.type || "").split(";")[0].toLowerCase();
  if (!mime.startsWith("image/") || mime === "image/jpeg" || mime === "image/png") {
    return file;
  }
  try {
    const bitmapUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new window.Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("No se pudo leer la imagen."));
        el.src = bitmapUrl;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9)
      );
      if (!blob) return file;
      const baseName = file.name.replace(/\.[^.]+$/, "") || "imagen";
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
    } finally {
      URL.revokeObjectURL(bitmapUrl);
    }
  } catch {
    return file;
  }
}

function detectAttachmentKind(file: File): "image" | "audio" | "video" | "document" {
  const mime = (file.type || "").split(";")[0].toLowerCase();
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (mime.startsWith("image/") || ["jpg", "jpeg", "png", "webp"].includes(ext)) return "image";
  if (mime.startsWith("audio/") || ["ogg", "opus", "mp3", "m4a", "aac", "amr"].includes(ext)) {
    return "audio";
  }
  if (mime === "video/mp4" || mime === "video/3gpp" || ["mp4", "3gp"].includes(ext)) return "video";
  return "document";
}

function BandejaContent() {
  const searchParams = useSearchParams();
  const initialChatParam = searchParams.get("chat") ?? "";
  const initialContactParam = searchParams.get("contact") ?? "";

  const [conversations, setConversations] = useState<CrmConversation[]>([]);
  const [totalConversations, setTotalConversations] = useState(0);
  const [unsavedTotal, setUnsavedTotal] = useState(0);
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);

  const [canManage, setCanManage] = useState(false);
  const [selected, setSelected] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [onlyNew, setOnlyNew] = useState(false);

  // Caché en memoria por conversación para abrir chats instantáneamente (0 ms).
  const threadCacheRef = useRef<Map<string, ThreadCacheEntry>>(new Map());
  const [activeThread, setActiveThread] = useState<{
    id: string;
    messages: CrmMessage[];
    hasMore: boolean;
    mediaCount: number;
    conversation?: CrmConversation;
  }>({ id: "", messages: [], hasMore: false, mediaCount: 0 });
  const [loadingThread, setLoadingThread] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);

  // Adjuntos, drag & drop y grabación de audio
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [canRecordAudio, setCanRecordAudio] = useState(false);
  const [recording, setRecording] = useState(false);
  const [encodingAudio, setEncodingAudio] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [typingPinged, setTypingPinged] = useState(false);

  // Modal de guardado rápido de contacto
  const [tags, setTags] = useState<CrmTag[]>([]);
  const [canManageTags, setCanManageTags] = useState(false);
  const [contactForm, setContactForm] = useState<ContactFormState | null>(null);
  const [contactBusy, setContactBusy] = useState(false);
  const [contactError, setContactError] = useState("");
  const [newTagName, setNewTagName] = useState("");
  const [notes, setNotes] = useState<CrmNote[]>([]);
  const [noteDraft, setNoteDraft] = useState("");

  const listAbortRef = useRef<AbortController | null>(null);
  const threadAbortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const captureRef = useRef<VoiceCaptureSession | null>(null);
  const recorderTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastTypingPingRef = useRef<Map<string, number>>(new Map());
  const loadedConvLimitRef = useRef(CONV_PAGE_SIZE);
  const pollTickRef = useRef(0);
  const lastConvSignalRef = useRef<Map<string, string>>(new Map());
  const deepLinkHandledRef = useRef("");

  useEffect(() => {
    setCanRecordAudio(
      typeof window !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia)
    );
  }, []);

  const clearPendingAttachment = useCallback(() => {
    setPendingAttachment((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const stopRecordingTimer = useCallback(() => {
    if (recorderTimerRef.current) {
      clearInterval(recorderTimerRef.current);
      recorderTimerRef.current = null;
    }
    setRecording(false);
    setRecordingSec(0);
  }, []);

  useEffect(() => {
    return () => {
      captureRef.current?.cancel();
      captureRef.current = null;
      stopRecordingTimer();
    };
  }, [stopRecordingTimer]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    requestAnimationFrame(() => {
      endRef.current?.scrollIntoView({ block: "end", behavior });
    });
  }, []);

  const isNearBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  }, []);

  // Debounce de búsqueda en servidor (250 ms)
  useEffect(() => {
    const t = setTimeout(() => {
      loadedConvLimitRef.current = CONV_PAGE_SIZE;
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!typingPinged) return;
    const t = setTimeout(() => setTypingPinged(false), 6000);
    return () => clearTimeout(t);
  }, [typingPinged]);

  const pingTyping = useCallback((conversationId: string) => {
    if (!conversationId) return;
    const now = Date.now();
    const last = lastTypingPingRef.current.get(conversationId) ?? 0;
    if (now - last < TYPING_THROTTLE_MS) return;
    lastTypingPingRef.current.set(conversationId, now);
    api<{ sent: boolean }>(`/api/crm/conversations/${conversationId}/typing`, "POST")
      .then((res) => {
        if (res.sent) setTypingPinged(true);
      })
      .catch(() => {});
  }, []);

  const stageFile = useCallback(async (rawFile: File, voice = false) => {
    setError("");
    let file = await normalizeImageIfNeeded(rawFile);
    const rawMime = (file.type || "").split(";")[0].toLowerCase();
    const ext = (file.name.split(".").pop() || "").toLowerCase();

    // Convierte audios WebM o WAV a Ogg/Opus mono para que WhatsApp siempre los acepte.
    if (rawMime === "audio/webm" || rawMime === "audio/wav" || ext === "wav") {
      try {
        setEncodingAudio(true);
        file = await convertAudioToOggOpus(file);
      } catch {
        setError("No se pudo convertir el audio. Intenta con .ogg, .mp3 o .m4a.");
        return;
      } finally {
        setEncodingAudio(false);
      }
    } else if (rawMime === "video/webm") {
      setError("WhatsApp no admite videos WebM. Sube el video en formato MP4.");
      return;
    }

    const kind = detectAttachmentKind(file);
    const maxMb = kind === "image" ? 5 : kind === "audio" || kind === "video" ? 16 : 25;
    if (file.size > maxMb * 1024 * 1024) {
      setError(`El archivo supera el límite de WhatsApp para este tipo (${maxMb} MB).`);
      return;
    }
    const previewUrl =
      kind === "image" || kind === "audio" || kind === "video"
        ? URL.createObjectURL(file)
        : null;
    setPendingAttachment((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return { file, kind, previewUrl, voice };
    });
  }, []);

  const startRecording = async () => {
    if (!selected || busy || recording || encodingAudio) return;
    setError("");
    try {
      const session = await startOggVoiceCapture();
      captureRef.current = session;
      setRecording(true);
      setRecordingSec(0);
      pingTyping(selected);
      recorderTimerRef.current = setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      captureRef.current?.cancel();
      captureRef.current = null;
      stopRecordingTimer();
      setError("No se pudo acceder al micrófono. Revisa los permisos del navegador.");
    }
  };

  const stopRecording = async (cancel: boolean) => {
    const session = captureRef.current;
    captureRef.current = null;
    stopRecordingTimer();
    if (!session) return;
    if (cancel) {
      session.cancel();
      return;
    }
    setEncodingAudio(true);
    try {
      const oggFile = await session.stop();
      if (oggFile) {
        await stageFile(oggFile, true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo codificar la nota de voz.");
    } finally {
      setEncodingAudio(false);
    }
  };

  const loadTags = useCallback(async () => {
    const data = await api<{ tags: CrmTag[]; canManage: boolean }>("/api/crm/tags");
    setTags(data.tags);
    setCanManageTags(data.canManage);
  }, []);

  const fetchConversations = useCallback(
    async (opts?: { silent?: boolean; appendOffset?: number }) => {
      const isAppend = typeof opts?.appendOffset === "number" && opts.appendOffset > 0;
      if (!isAppend) {
        listAbortRef.current?.abort();
        listAbortRef.current = new AbortController();
      }
      const signal = isAppend ? undefined : listAbortRef.current?.signal;

      if (!opts?.silent && !isAppend) setLoadingConversations(true);
      if (isAppend) setLoadingMoreConversations(true);

      const limit = isAppend ? CONV_PAGE_SIZE : loadedConvLimitRef.current;
      const offset = isAppend ? opts.appendOffset! : 0;
      const params = new URLSearchParams({
        search: debouncedSearch,
        filter: onlyNew ? "unsaved" : "all",
        limit: String(limit),
        offset: String(offset),
      });

      try {
        const data = await api<{
          conversations: CrmConversation[];
          total: number;
          unsavedTotal: number;
          hasMore: boolean;
          canManage: boolean;
        }>(`/api/crm/conversations?${params}`, "GET", undefined, signal);

        setTotalConversations(data.total);
        setUnsavedTotal(data.unsavedTotal);
        setHasMoreConversations(data.hasMore);
        setCanManage(data.canManage);

        if (isAppend) {
          setConversations((prev) => {
            const seen = new Set(prev.map((c) => c.id));
            const next = [...prev, ...data.conversations.filter((c) => !seen.has(c.id))];
            loadedConvLimitRef.current = Math.max(CONV_PAGE_SIZE, next.length);
            return next;
          });
        } else {
          setConversations(data.conversations);
        }
        return data.conversations;
      } catch (err) {
        if (!isAbortError(err)) {
          setError(err instanceof Error ? err.message : "No se pudieron cargar las conversaciones.");
        }
        return null;
      } finally {
        if (!opts?.silent && !isAppend) setLoadingConversations(false);
        if (isAppend) setLoadingMoreConversations(false);
      }
    },
    [debouncedSearch, onlyNew]
  );

  const syncThread = useCallback(
    async (
      conversationId: string,
      opts?: { silent?: boolean; forceScrollBottom?: boolean }
    ) => {
      if (!conversationId) return;
      threadAbortRef.current?.abort();
      const controller = new AbortController();
      threadAbortRef.current = controller;

      const cached = threadCacheRef.current.get(conversationId);
      if (!cached && !opts?.silent) {
        setLoadingThread(true);
      }

      const shouldStickBottom = Boolean(opts?.forceScrollBottom) || !cached || isNearBottom();

      try {
        const data = await api<{
          conversation: CrmConversation;
          messages: CrmMessage[];
          hasMore: boolean;
          mediaCount: number;
          canManage: boolean;
        }>(
          `/api/crm/conversations/${conversationId}/messages?limit=${MSG_PAGE_SIZE}`,
          "GET",
          undefined,
          controller.signal
        );

        const prevEntry = threadCacheRef.current.get(conversationId);
        const mergedMessages = prevEntry
          ? mergeLatestMessages(prevEntry.messages, data.messages)
          : data.messages;
        const appendedNew =
          !prevEntry ||
          (mergedMessages.length > 0 &&
            prevEntry.messages[prevEntry.messages.length - 1]?.id !==
              mergedMessages[mergedMessages.length - 1]?.id);

        const nextEntry: ThreadCacheEntry = {
          messages: mergedMessages,
          hasMore: prevEntry ? prevEntry.hasMore : data.hasMore,
          mediaCount: data.mediaCount,
          conversation: data.conversation,
        };
        threadCacheRef.current.set(conversationId, nextEntry);

        setCanManage(data.canManage);
        setActiveThread((prev) => {
          if (
            prev.id === conversationId &&
            prev.messages === nextEntry.messages &&
            prev.hasMore === nextEntry.hasMore &&
            prev.mediaCount === nextEntry.mediaCount &&
            prev.conversation?.name === nextEntry.conversation?.name &&
            prev.conversation?.is_saved === nextEntry.conversation?.is_saved
          ) {
            return prev;
          }
          return { id: conversationId, ...nextEntry };
        });

        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  unread_count: 0,
                  name: data.conversation.name,
                  email: data.conversation.email,
                  company: data.conversation.company,
                  is_saved: data.conversation.is_saved,
                  tags: data.conversation.tags,
                }
              : c
          )
        );

        if (shouldStickBottom && (opts?.forceScrollBottom || appendedNew)) {
          scrollToBottom("auto");
        }
      } catch (err) {
        if (!isAbortError(err)) {
          setError(err instanceof Error ? err.message : "No se pudieron cargar los mensajes.");
        }
      } finally {
        if (threadAbortRef.current === controller) {
          setLoadingThread(false);
        }
      }
    },
    [isNearBottom, scrollToBottom]
  );

  const selectConversation = useCallback(
    (conversationId: string, fallbackConv?: CrmConversation) => {
      if (recording) stopRecording(true);
      clearPendingAttachment();
      setSelected(conversationId);
      setDraft("");
      setError("");
      setTypingPinged(false);

      const cached = threadCacheRef.current.get(conversationId);
      if (cached) {
        setActiveThread({
          id: conversationId,
          ...cached,
          conversation: fallbackConv ?? cached.conversation,
        });
        setLoadingThread(false);
        scrollToBottom("auto");
      } else {
        setActiveThread({
          id: conversationId,
          messages: [],
          hasMore: false,
          mediaCount: 0,
          conversation: fallbackConv,
        });
        setLoadingThread(true);
      }

      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? { ...c, unread_count: 0 } : c))
      );

      syncThread(conversationId, { silent: Boolean(cached), forceScrollBottom: true });
    },
    [clearPendingAttachment, recording, scrollToBottom, syncThread]
  );

  useEffect(() => {
    loadTags().catch(() => {});
  }, [loadTags]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  useEffect(() => {
    const key = `${initialChatParam}|${initialContactParam}`;
    if (!initialChatParam && !initialContactParam) return;
    if (deepLinkHandledRef.current === key) return;
    deepLinkHandledRef.current = key;

    if (initialChatParam) {
      selectConversation(initialChatParam);
      return;
    }

    if (initialContactParam) {
      api<{ conversation: CrmConversation }>("/api/crm/conversations", "POST", {
        contactId: initialContactParam,
      })
        .then(({ conversation }) => {
          setConversations((prev) =>
            prev.some((c) => c.id === conversation.id) ? prev : [conversation, ...prev]
          );
          selectConversation(conversation.id, conversation);
        })
        .catch((err) => setError(err instanceof Error ? err.message : "No se pudo abrir el chat."));
    }
  }, [initialChatParam, initialContactParam, selectConversation]);

  // Polling inteligente cada 5 s (evita solapamiento y pausa sin red o en segundo plano)
  useEffect(() => {
    let pollingInFlight = false;
    const timer = setInterval(async () => {
      if (document.hidden || !navigator.onLine || pollingInFlight) return;
      pollingInFlight = true;
      try {
        pollTickRef.current += 1;

        const list = await fetchConversations({ silent: true });
        if (!selected) return;

        const updated = list?.find((c) => c.id === selected);
        const signalKey = updated
          ? `${updated.last_message_at ?? ""}|${updated.unread_count}|${updated.last_message_text ?? ""}`
          : "";
        const prevSignal = lastConvSignalRef.current.get(selected);
        if (updated) lastConvSignalRef.current.set(selected, signalKey);

        const cached = threadCacheRef.current.get(selected);
        const hasPendingStatus = Boolean(
          cached?.messages.some(
            (m) =>
              m.sender_type === "agent" &&
              (m.status === "sending" || m.status === "sent" || m.status === "delivered")
          )
        );

        const changed = Boolean(updated && prevSignal !== undefined && prevSignal !== signalKey);
        const hasUnread = Boolean(updated && updated.unread_count > 0);
        const periodicSync = pollTickRef.current % 3 === 0;

        if (changed || hasUnread || hasPendingStatus || periodicSync) {
          await syncThread(selected, { silent: true });
        }
      } finally {
        pollingInFlight = false;
      }
    }, POLL_MS);

    return () => clearInterval(timer);
  }, [fetchConversations, selected, syncThread]);

  const loadOlderMessages = async () => {
    if (!selected || loadingOlder) return;
    const entry = threadCacheRef.current.get(selected);
    const oldest = entry?.messages[0];
    if (!entry || !oldest || !entry.hasMore) return;

    setLoadingOlder(true);
    setError("");
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;

    try {
      const params = new URLSearchParams({
        before: oldest.created_at,
        beforeId: oldest.id,
        limit: String(MSG_PAGE_SIZE),
      });
      const data = await api<{ messages: CrmMessage[]; hasMore: boolean }>(
        `/api/crm/conversations/${selected}/messages?${params}`
      );
      const merged = prependOlderMessages(entry.messages, data.messages);
      const nextEntry: ThreadCacheEntry = {
        ...entry,
        messages: merged,
        hasMore: data.hasMore,
      };
      threadCacheRef.current.set(selected, nextEntry);
      setActiveThread({ id: selected, ...nextEntry });

      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight + prevTop;
        }
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar mensajes anteriores.");
    } finally {
      setLoadingOlder(false);
    }
  };

  const messages = activeThread.id === selected ? activeThread.messages : [];
  const current =
    conversations.find((c) => c.id === selected) ??
    (activeThread.id === selected ? activeThread.conversation : undefined);
  const activeMediaCount = activeThread.id === selected ? activeThread.mediaCount : 0;
  const activeHasMore = activeThread.id === selected ? activeThread.hasMore : false;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !selected) return;
    if (!pendingAttachment && !draft.trim()) return;

    setBusy(true);
    setError("");
    try {
      if (pendingAttachment) {
        const form = new FormData();
        form.append("file", pendingAttachment.file, pendingAttachment.file.name);
        if (pendingAttachment.kind !== "audio" && draft.trim()) {
          form.append("caption", draft.trim());
        }
        if (pendingAttachment.voice) {
          form.append("voice", "1");
        }
        const res = await fetch(`/api/crm/conversations/${selected}/messages`, {
          method: "POST",
          body: form,
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error || "No se pudo enviar el archivo.");
        clearPendingAttachment();
        setDraft("");
      } else {
        await api(`/api/crm/conversations/${selected}/messages`, "POST", { text: draft });
        setDraft("");
      }
      lastTypingPingRef.current.delete(selected);
      setTypingPinged(false);
      await Promise.all([
        syncThread(selected, { silent: true, forceScrollBottom: true }),
        fetchConversations({ silent: true }),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar.");
      await syncThread(selected, { silent: true });
    } finally {
      setBusy(false);
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) stageFile(file);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const file = Array.from(e.clipboardData.files)[0];
    if (file) {
      e.preventDefault();
      stageFile(file);
    }
  };

  const deleteSingleMedia = async (messageId: string) => {
    if (
      !window.confirm(
        "¿Eliminar este archivo del chat y del almacenamiento en Cloudflare R2? Esta acción no se puede deshacer."
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/api/crm/messages/${messageId}/media`, "DELETE");
      await syncThread(selected, { silent: true });
      setNotice("Archivo eliminado del chat y del almacenamiento R2.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el archivo.");
    } finally {
      setBusy(false);
    }
  };

  const clearChatMedia = async (conversationId: string, count: number) => {
    if (
      !window.confirm(
        `¿Eliminar los ${count} archivo(s) de este chat en Cloudflare R2? Los mensajes de texto se conservarán.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await api<{ deletedFiles: number }>(
        `/api/crm/conversations/${conversationId}/media`,
        "DELETE"
      );
      await syncThread(conversationId, { silent: true });
      setNotice(`Se eliminaron ${res.deletedFiles} archivo(s) del almacenamiento R2.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron eliminar los archivos.");
    } finally {
      setBusy(false);
    }
  };

  const deleteSingleMessage = async (messageId: string) => {
    if (
      !window.confirm(
        "¿Eliminar este mensaje específico del CRM (y su archivo adjunto si tiene)?\n\nNota: solo se borra en Bel Brows, no del WhatsApp del cliente."
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/api/crm/messages/${messageId}`, "DELETE");
      if (selected) {
        const prevEntry = threadCacheRef.current.get(selected);
        if (prevEntry) {
          const filtered = prevEntry.messages.filter((m) => m.id !== messageId);
          const nextEntry = { ...prevEntry, messages: filtered };
          threadCacheRef.current.set(selected, nextEntry);
          setActiveThread({ id: selected, ...nextEntry });
        }
        await Promise.all([
          syncThread(selected, { silent: true }),
          fetchConversations({ silent: true }),
        ]);
      }
      setNotice("Mensaje eliminado del CRM.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el mensaje.");
    } finally {
      setBusy(false);
    }
  };

  const deleteChat = async (conversationId: string, label: string) => {
    if (
      !window.confirm(
        `¿Eliminar todo el chat con ${label}, sus mensajes y archivos adjuntos del CRM?\n\nEl contacto (etiquetas y notas) se conservará. Solo se borra en Bel Brows, no del WhatsApp del cliente.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/api/crm/conversations/${conversationId}`, "DELETE");
      threadCacheRef.current.delete(conversationId);
      lastConvSignalRef.current.delete(conversationId);
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      if (selected === conversationId) {
        setSelected("");
        setActiveThread({ id: "", messages: [], hasMore: false, mediaCount: 0 });
      }
      await fetchConversations({ silent: true });
      setNotice("Chat eliminado del CRM.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el chat.");
    } finally {
      setBusy(false);
    }
  };

  const openContactModal = (c: CrmConversation) => {
    setContactError("");
    setNewTagName("");
    setNoteDraft("");
    setNotes([]);
    setContactForm({
      contactId: c.contact_id,
      phone: c.phone,
      name: c.name ?? "",
      email: c.email ?? "",
      company: c.company ?? "",
      tagIds: c.tags.map((t) => t.id),
      isSaved: c.is_saved,
    });
    api<{ notes: CrmNote[] }>(`/api/crm/contacts/${c.contact_id}/notes`)
      .then((d) => setNotes(d.notes))
      .catch((e) => setContactError(e.message));
  };

  const saveContactForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactForm || contactBusy) return;
    setContactBusy(true);
    setContactError("");
    try {
      await api(`/api/crm/contacts/${contactForm.contactId}`, "PUT", {
        phone: contactForm.phone,
        name: contactForm.name,
        email: contactForm.email,
        company: contactForm.company,
        tagIds: contactForm.tagIds,
      });
      await Promise.all([
        fetchConversations({ silent: true }),
        selected ? syncThread(selected, { silent: true }) : Promise.resolve(),
      ]);
      setContactForm(null);
      setNotice("Contacto guardado correctamente.");
    } catch (err) {
      setContactError(err instanceof Error ? err.message : "No se pudo guardar el contacto.");
    } finally {
      setContactBusy(false);
    }
  };

  const createQuickTag = async () => {
    const trimmed = newTagName.trim();
    if (!trimmed || !contactForm || contactBusy) return;
    setContactBusy(true);
    setContactError("");
    try {
      const created = await api<CrmTag>("/api/crm/tags", "POST", { name: trimmed });
      setTags((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setContactForm((prev) =>
        prev ? { ...prev, tagIds: [...new Set([...prev.tagIds, created.id])] } : prev
      );
      setNewTagName("");
    } catch (err) {
      setContactError(err instanceof Error ? err.message : "No se pudo crear la etiqueta.");
    } finally {
      setContactBusy(false);
    }
  };

  const addQuickNote = async () => {
    if (!contactForm || !noteDraft.trim() || contactBusy) return;
    setContactBusy(true);
    setContactError("");
    try {
      await api(`/api/crm/contacts/${contactForm.contactId}/notes`, "POST", { text: noteDraft });
      setNoteDraft("");
      const data = await api<{ notes: CrmNote[] }>(
        `/api/crm/contacts/${contactForm.contactId}/notes`
      );
      setNotes(data.notes);
    } catch (err) {
      setContactError(err instanceof Error ? err.message : "No se pudo guardar la nota.");
    } finally {
      setContactBusy(false);
    }
  };

  const renderMessageContent = (m: CrmMessage) => {
    const mediaUrl = `/api/crm/messages/${m.id}/media`;
    const downloadUrl = `${mediaUrl}?download=1`;
    const caption =
      m.content_text &&
      !FALLBACK_LABELS.has(m.content_text) &&
      m.content_text !== m.media_filename
        ? m.content_text
        : null;

    if (m.media_deleted) {
      return (
        <div className="space-y-1">
          <div className="italic text-mute">Archivo eliminado del almacenamiento.</div>
          {caption && <div className="whitespace-pre-wrap break-words text-ink">{caption}</div>}
        </div>
      );
    }

    if (!m.has_media) {
      return <div className="whitespace-pre-wrap break-words text-ink">{m.content_text}</div>;
    }

    const sizeLabel = formatBytes(m.media_size);

    return (
      <div className="space-y-1.5">
        {m.content_type === "image" && (
          <button
            type="button"
            onClick={() =>
              setLightbox({ url: mediaUrl, title: m.media_filename || caption || "Imagen" })
            }
            className="block rounded-xl overflow-hidden border border-line bg-card cursor-pointer"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={mediaUrl}
              alt={caption || "Imagen"}
              loading="lazy"
              className="max-h-64 max-w-full object-contain"
            />
          </button>
        )}

        {m.content_type === "sticker" && (
          <button
            type="button"
            onClick={() => setLightbox({ url: mediaUrl, title: "Sticker" })}
            className="block cursor-pointer"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={mediaUrl}
              alt="Sticker"
              loading="lazy"
              className="w-28 h-28 object-contain"
            />
          </button>
        )}

        {m.content_type === "audio" && (
          <div className="space-y-1">
            <audio controls preload="none" src={mediaUrl} className="w-60 max-w-full h-9" />
            <a
              href={downloadUrl}
              className="inline-flex items-center gap-1 text-[10px] text-plum hover:underline"
            >
              <Download className="w-3 h-3" /> Descargar audio {sizeLabel ? `(${sizeLabel})` : ""}
            </a>
          </div>
        )}

        {m.content_type === "video" && (
          <video
            controls
            preload="metadata"
            src={mediaUrl}
            className="max-h-64 max-w-full rounded-xl bg-ink/10"
          />
        )}

        {m.content_type !== "image" &&
          m.content_type !== "sticker" &&
          m.content_type !== "audio" &&
          m.content_type !== "video" && (
            <a
              href={downloadUrl}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-card border border-line hover:border-line-strong text-ink"
            >
              <FileText className="w-5 h-5 text-plum shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">
                  {m.media_filename || m.content_text || "Archivo adjunto"}
                </div>
                <div className="text-[10px] text-sub">
                  {sizeLabel ? `${sizeLabel} · ` : ""}Clic para descargar
                </div>
              </div>
              <Download className="w-4 h-4 text-plum shrink-0" />
            </a>
          )}

        {caption && <div className="whitespace-pre-wrap break-words text-ink">{caption}</div>}

        <div className="flex items-center gap-3 text-[10px] text-sub">
          {(m.content_type === "image" || m.content_type === "video") && (
            <a href={downloadUrl} className="inline-flex items-center gap-1 text-plum hover:underline">
              <Download className="w-3 h-3" /> Descargar {sizeLabel ? `(${sizeLabel})` : ""}
            </a>
          )}
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => deleteSingleMedia(m.id)}
              className="inline-flex items-center gap-1 text-rose-700 hover:underline cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3 h-3" /> Eliminar archivo
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="eyebrow">CRM WhatsApp</div>
          <h1 className="font-display text-3xl text-ink">Bandeja</h1>
        </div>
        {notice && (
          <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs">
            {notice}
          </div>
        )}
      </div>

      {error && <div className="text-xs text-rose-700">{error}</div>}

      <div className="grid md:grid-cols-[20rem_1fr] gap-4">
        <div
          className={`bg-card border border-line rounded-2xl flex flex-col max-h-[calc(100dvh-14.5rem)] lg:max-h-[72vh] shadow-soft overflow-hidden ${
            selected ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="p-3 border-b border-line space-y-2">
            <label className="relative block">
              <Search className="w-3.5 h-3.5 text-mute absolute left-3 top-2.5" />
              <input
                className={`${INPUT} pl-8`}
                placeholder="Buscar cliente, teléfono o etiqueta"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </label>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  loadedConvLimitRef.current = CONV_PAGE_SIZE;
                  setOnlyNew(false);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                  !onlyNew
                    ? "bg-plum text-paper border-plum"
                    : "border-line text-sub hover:bg-lilac"
                }`}
              >
                Todos ({totalConversations})
              </button>
              <button
                type="button"
                onClick={() => {
                  loadedConvLimitRef.current = CONV_PAGE_SIZE;
                  setOnlyNew(true);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                  onlyNew
                    ? "bg-plum text-paper border-plum"
                    : "border-line text-sub hover:bg-lilac"
                }`}
              >
                Sin guardar ({unsavedTotal})
              </button>
            </div>
          </div>

          <ul className="overflow-y-auto flex-1">
            {loadingConversations && conversations.length === 0 && (
              <li className="p-4 space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="space-y-1.5 animate-pulse">
                    <div className="h-3.5 w-2/3 rounded bg-lilac" />
                    <div className="h-3 w-full rounded bg-paper" />
                  </div>
                ))}
              </li>
            )}

            {!loadingConversations && conversations.length === 0 && (
              <li className="p-4 text-xs text-sub">
                {debouncedSearch
                  ? "No se encontraron conversaciones con esa búsqueda."
                  : onlyNew
                    ? "No hay números nuevos pendientes de guardar."
                    : "Aún no hay conversaciones."}
              </li>
            )}

            {conversations.map((c) => {
              const avatarInitials = (c.name || c.phone || "?")
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase() || "")
                .join("");
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => selectConversation(c.id, c)}
                    className={`w-full text-left p-3 border-b border-line transition-colors cursor-pointer flex items-start gap-2.5 ${
                      c.id === selected ? "bg-lilac" : "hover:bg-paper"
                    }`}
                  >
                    <span className="w-9 h-9 rounded-full bg-lilac border border-line-strong flex items-center justify-center font-display text-plum text-xs shrink-0 mt-0.5">
                      {avatarInitials}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center justify-between gap-2 text-sm text-ink">
                        <span className="truncate font-medium">{c.name || `+${c.phone}`}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          {!c.is_saved && (
                            <span className="px-1.5 py-0.5 rounded-full bg-apricot-soft text-ink text-[10px] font-medium">
                              Nuevo
                            </span>
                          )}
                          {c.unread_count > 0 && (
                            <span className="px-2 rounded-full bg-plum text-paper text-[10px] leading-5 tabular-nums">
                              {c.unread_count}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="block truncate text-xs text-sub mt-0.5">
                        {c.last_message_text || "Sin mensajes aún"}
                      </span>
                      {c.tags.length > 0 && (
                        <span className="flex flex-wrap gap-1 mt-1">
                          {c.tags.slice(0, 3).map((t) => (
                            <span
                              key={t.id}
                              className="px-1.5 py-0.5 rounded bg-lilac text-plum text-[10px]"
                            >
                              {t.name}
                            </span>
                          ))}
                        </span>
                      )}
                      <span className="block text-[10px] text-mute mt-1 tabular-nums">
                        {time(c.last_message_at)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}

            {hasMoreConversations && (
              <li className="p-3">
                <button
                  type="button"
                  disabled={loadingMoreConversations}
                  onClick={() => fetchConversations({ appendOffset: conversations.length })}
                  className="w-full py-2 rounded-xl border border-line hover:bg-lilac text-plum text-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  {loadingMoreConversations && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {loadingMoreConversations ? "Cargando..." : "Cargar más conversaciones"}
                </button>
              </li>
            )}
          </ul>
        </div>

        {selected && current ? (
          <section
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className="relative bg-card border border-line rounded-2xl flex flex-col h-[calc(100dvh-14.5rem)] lg:h-[72vh] min-w-0 shadow-soft overflow-hidden"
          >
            {isDragging && (
              <div className="absolute inset-0 z-30 bg-plum/90 backdrop-blur-xs text-paper flex flex-col items-center justify-center gap-2 p-6 text-center pointer-events-none">
                <Upload className="w-8 h-8" />
                <div className="font-display text-xl">Suelta el archivo aquí</div>
                <div className="text-xs opacity-90">
                  Fotos (JPG/PNG/WebP), audios (MP3/M4A/OGG), videos (MP4) o documentos (PDF, Word, Excel)
                </div>
              </div>
            )}

            <header className="p-3 border-b border-line flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  className="md:hidden text-plum text-xs cursor-pointer"
                  onClick={() => setSelected("")}
                >
                  ← Volver
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-ink font-medium truncate">
                      {current.name || "Número nuevo"}
                    </span>
                    {!current.is_saved && (
                      <span className="px-2 py-0.5 rounded-full bg-apricot-soft text-ink text-[10px] font-medium shrink-0">
                        Sin guardar
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-sub">
                    <span className="tabular-nums">+{current.phone}</span>
                    {current.tags.map((t) => (
                      <span
                        key={t.id}
                        className="px-1.5 py-0.5 rounded bg-lilac text-plum text-[10px]"
                      >
                        {t.name}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {canManage && activeMediaCount > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => clearChatMedia(current.id, activeMediaCount)}
                    className="px-3 py-1.5 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Vaciar archivos ({activeMediaCount})
                  </button>
                )}

                {canManage && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => deleteChat(current.id, current.name || `+${current.phone}`)}
                    className="px-3 py-1.5 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Eliminar este chat y sus mensajes del CRM"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Eliminar chat
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => openContactModal(current)}
                  className={
                    current.is_saved
                      ? "px-3 py-1.5 rounded-xl border border-line hover:bg-lilac text-body text-xs flex items-center gap-1.5 cursor-pointer"
                      : `${BUTTON} py-1.5 px-3 flex items-center gap-1.5`
                  }
                >
                  {current.is_saved ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5" /> Editar contacto
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5" /> Guardar contacto
                    </>
                  )}
                </button>
              </div>
            </header>

            {!current.is_saved && (
              <div className="px-3 py-2 bg-apricot-soft/70 border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs text-ink">
                <span>
                  Este número escribió por primera vez. Guárdalo con su nombre y etiquetas en el CRM.
                </span>
                <button
                  type="button"
                  onClick={() => openContactModal(current)}
                  className="text-plum font-medium underline underline-offset-2 cursor-pointer"
                >
                  Guardar ahora
                </button>
              </div>
            )}

            <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2">
              {activeHasMore && !loadingThread && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={loadOlderMessages}
                    className="px-3 py-1.5 rounded-xl bg-paper border border-line hover:bg-lilac text-plum text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {loadingOlder ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5" />
                    )}
                    {loadingOlder ? "Cargando historial..." : "Cargar mensajes anteriores"}
                  </button>
                </div>
              )}

              {loadingThread && messages.length === 0 ? (
                <div className="space-y-3 py-2 animate-pulse">
                  <div className="h-12 w-3/5 rounded-2xl bg-paper" />
                  <div className="h-10 w-2/5 rounded-2xl bg-lilac ml-auto" />
                  <div className="h-14 w-1/2 rounded-2xl bg-paper" />
                  <div className="h-10 w-1/3 rounded-2xl bg-lilac ml-auto" />
                </div>
              ) : messages.length === 0 ? (
                <div className="text-xs text-sub text-center py-8">
                  Aún no hay mensajes en esta conversación.
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`max-w-[80%] w-fit rounded-2xl px-3 py-2 text-xs ${
                      m.sender_type === "customer" ? "bg-paper" : "bg-lilac ml-auto"
                    }`}
                  >
                    {renderMessageContent(m)}
                    <div className="flex items-center justify-between gap-3 text-[10px] text-mute mt-1">
                      <span>
                        {time(m.created_at)} {STATUS[m.status]}
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => deleteSingleMessage(m.id)}
                          aria-label="Eliminar mensaje"
                          title="Eliminar este mensaje del CRM"
                          className="inline-flex items-center gap-0.5 text-mute hover:text-rose-700 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {m.error_text && <div className="text-[10px] text-rose-700">{m.error_text}</div>}
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>

            {pendingAttachment && (
              <div className="px-3 py-2 border-t border-line bg-paper/80 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {pendingAttachment.kind === "image" && pendingAttachment.previewUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={pendingAttachment.previewUrl}
                      alt="Vista previa"
                      className="w-12 h-12 rounded-lg object-cover border border-line shrink-0"
                    />
                  )}
                  {pendingAttachment.kind === "audio" && pendingAttachment.previewUrl && (
                    <audio
                      controls
                      src={pendingAttachment.previewUrl}
                      className="h-8 max-w-[220px]"
                    />
                  )}
                  {(pendingAttachment.kind === "video" || pendingAttachment.kind === "document") && (
                    <FileText className="w-6 h-6 text-plum shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-medium text-ink">
                      {pendingAttachment.voice ? "Nota de voz lista" : pendingAttachment.file.name}
                    </div>
                    <div className="text-[10px] text-sub">
                      {formatBytes(pendingAttachment.file.size)}
                      {pendingAttachment.kind === "audio"
                        ? " · Listo para enviar"
                        : " · Puedes escribir un texto opcional"}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Quitar archivo"
                  onClick={clearPendingAttachment}
                  className="p-1.5 rounded-lg hover:bg-lilac text-sub cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {typingPinged && !recording && (
              <div className="px-3 pt-1.5 text-[10px] text-sub">
                El cliente ve «escribiendo...» en su WhatsApp
              </div>
            )}

            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) stageFile(file);
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,audio/*,video/mp4,video/3gpp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.ogg,.mp3,.m4a,.aac,.amr"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) stageFile(file);
              }}
            />

            {recording || encodingAudio ? (
              <div className="p-3 border-t border-line flex items-center justify-between gap-2 bg-rose-50/70">
                <div className="flex items-center gap-2 text-xs text-rose-700 font-medium">
                  {encodingAudio ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Preparando nota de voz (OGG/Opus)...
                    </>
                  ) : (
                    <>
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                      Grabando nota de voz {formatDuration(recordingSec)}
                    </>
                  )}
                </div>
                {!encodingAudio && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => stopRecording(true)}
                      className="px-3 py-1.5 rounded-xl border border-line bg-card text-xs text-sub hover:bg-paper cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => stopRecording(false)}
                      className="px-3.5 py-1.5 rounded-xl bg-plum text-paper text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" /> Detener
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={send} className="p-3 border-t border-line flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  title="Enviar plantilla aprobada (funciona incluso fuera de 24 h)"
                  aria-label="Enviar plantilla"
                  onClick={() => setTemplateModalOpen(true)}
                  className="p-2 rounded-xl border border-line hover:bg-lilac text-plum cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  title="Subir foto o abrir cámara"
                  aria-label="Subir foto"
                  onClick={() => imageInputRef.current?.click()}
                  className="p-2 rounded-xl border border-line hover:bg-lilac text-plum cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <ImageIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  title="Adjuntar audio, video o archivo"
                  aria-label="Adjuntar archivo"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 rounded-xl border border-line hover:bg-lilac text-plum cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                {canRecordAudio && !pendingAttachment && (
                  <button
                    type="button"
                    disabled={busy}
                    title="Grabar nota de voz"
                    aria-label="Grabar nota de voz"
                    onClick={startRecording}
                    className="p-2 rounded-xl border border-line hover:bg-lilac text-plum cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <Mic className="w-4 h-4" />
                  </button>
                )}

                <input
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-paper border border-line text-xs"
                  placeholder={
                    pendingAttachment
                      ? pendingAttachment.kind === "audio"
                        ? "Audio listo — pulsa Enviar"
                        : "Comentario opcional para el archivo..."
                      : "Escribe un mensaje o arrastra una foto/audio aquí"
                  }
                  disabled={busy || pendingAttachment?.kind === "audio"}
                  maxLength={4096}
                  value={draft}
                  onPaste={handlePaste}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDraft(next);
                    if (next.trim().length > 0 && selected) pingTyping(selected);
                  }}
                />
                <button
                  disabled={busy || (!pendingAttachment && !draft.trim())}
                  className="px-4 py-2 rounded-xl bg-plum text-paper text-xs cursor-pointer disabled:opacity-50 shrink-0 flex items-center gap-1.5"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Enviar
                </button>
              </form>
            )}
          </section>
        ) : (
          <div className="hidden md:flex flex-col items-center justify-center gap-3 bg-card border border-line rounded-2xl h-[72vh] text-xs text-sub p-6 text-center shadow-soft animate-fade-up">
            {loadingThread ? (
              <div className="space-y-2.5 w-56">
                <div className="h-3.5 w-2/3 mx-auto rounded-lg skeleton-shimmer" />
                <div className="h-3 w-full rounded-lg skeleton-shimmer" />
              </div>
            ) : (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/empty-salon-lineart.jpg"
                  alt="Selecciona una conversación"
                  width={96}
                  height={96}
                  loading="lazy"
                  className="w-24 h-24 rounded-2xl object-contain mix-blend-multiply opacity-85"
                />
                <div className="font-display text-xl text-ink">Bandeja de WhatsApp</div>
                <p className="text-xs text-sub max-w-xs">
                  Elige una conversación para ver el chat o guardar el contacto.
                </p>
              </>
            )}
          </div>
        )}
      </div>

      {templateModalOpen && selected && current && (
        <TemplatePickerModal
          conversationId={selected}
          contactName={current.name}
          phone={current.phone}
          onClose={() => setTemplateModalOpen(false)}
          onSent={async () => {
            await Promise.all([
              syncThread(selected, { silent: true, forceScrollBottom: true }),
              fetchConversations({ silent: true }),
            ]);
            setNotice("Plantilla enviada por WhatsApp.");
          }}
        />
      )}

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

      {contactForm && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-line rounded-3xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-float">
            <div className="flex justify-between items-center">
              <div>
                <div className="eyebrow">
                  {contactForm.isSaved ? "Ficha del cliente" : "Nuevo contacto WhatsApp"}
                </div>
                <h3 className="font-display text-xl text-ink">
                  {contactForm.isSaved ? "Editar contacto" : "Guardar contacto"}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                className="text-sub cursor-pointer"
                onClick={() => setContactForm(null)}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-3 py-2 rounded-xl bg-paper border border-line text-xs flex items-center justify-between">
              <span className="text-sub">WhatsApp</span>
              <span className="font-medium text-ink tabular-nums">+{contactForm.phone}</span>
            </div>

            {contactError && <div className="text-xs text-rose-700">{contactError}</div>}

            <form onSubmit={saveContactForm} className="space-y-2.5">
              <label className="block text-[11px] text-sub">
                Nombre del cliente
                <input
                  autoFocus
                  required
                  maxLength={120}
                  className={`${INPUT} mt-1`}
                  placeholder="Ej. María Quispe"
                  value={contactForm.name}
                  onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                />
              </label>

              <label className="block text-[11px] text-sub">
                Correo (opcional)
                <input
                  type="email"
                  maxLength={160}
                  className={`${INPUT} mt-1`}
                  placeholder="cliente@correo.com"
                  value={contactForm.email}
                  onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                />
              </label>

              <label className="block text-[11px] text-sub">
                Empresa / Referencia (opcional)
                <input
                  maxLength={120}
                  className={`${INPUT} mt-1`}
                  placeholder="Ej. Recomendada por Lucía / Instagram"
                  value={contactForm.company}
                  onChange={(e) => setContactForm({ ...contactForm, company: e.target.value })}
                />
              </label>

              <div className="space-y-2 pt-1">
                <div className="eyebrow">Etiquetas</div>
                {tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((t) => {
                      const active = contactForm.tagIds.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() =>
                            setContactForm({
                              ...contactForm,
                              tagIds: active
                                ? contactForm.tagIds.filter((id) => id !== t.id)
                                : [...contactForm.tagIds, t.id],
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${
                            active
                              ? "bg-plum text-paper border-plum"
                              : "bg-paper text-body border-line hover:bg-lilac"
                          }`}
                        >
                          {t.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-mute">Aún no hay etiquetas creadas.</div>
                )}

                {canManageTags && (
                  <div className="flex gap-1.5">
                    <input
                      maxLength={40}
                      className={INPUT}
                      placeholder="Crear etiqueta rápida (ej. VIP, Cejas)"
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          createQuickTag();
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={contactBusy || !newTagName.trim()}
                      onClick={createQuickTag}
                      className="px-3 py-2 rounded-xl border border-line hover:bg-lilac text-plum text-xs flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Crear
                    </button>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setContactForm(null)}
                  className="px-4 py-2 rounded-xl border border-line text-xs text-body hover:bg-paper cursor-pointer"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={contactBusy} className={BUTTON}>
                  {contactBusy ? "Guardando..." : "Guardar contacto"}
                </button>
              </div>
            </form>

            <div className="space-y-2 border-t border-line pt-3">
              <h4 className="eyebrow">Notas rápidas</h4>
              <div className="flex gap-2">
                <input
                  className={INPUT}
                  maxLength={2000}
                  placeholder="Ej. Interesada en microblading viernes 4pm"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addQuickNote();
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={contactBusy || !noteDraft.trim()}
                  onClick={addQuickNote}
                  className={BUTTON}
                >
                  Agregar
                </button>
              </div>
              {notes.length > 0 && (
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {notes.map((n) => (
                    <div key={n.id} className="p-2.5 rounded-xl bg-paper border border-line text-xs">
                      <div className="text-ink whitespace-pre-wrap">{n.note_text}</div>
                      <div className="text-[10px] text-mute mt-1">
                        {n.author} · {time(n.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BandejaPage() {
  return (
    <Suspense fallback={<div className="text-xs text-sub">Cargando bandeja...</div>}>
      <BandejaContent />
    </Suspense>
  );
}
