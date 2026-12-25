import { recordAuditLog } from "../audit";
import type { CrmTag } from "./contacts";
import { CrmError, type CrmContext } from "./context";
import { decryptSecret } from "./crypto";
import {
  deleteUnreferencedR2Keys,
  MAX_MEDIA_BYTES,
  mediaObjectKey,
  safeDownloadFilename,
} from "./media";
import {
  sendMediaMessage,
  sendText,
  sendTypingIndicator,
  uploadMediaToMeta,
  type OutboundMediaType,
} from "./meta";
import { findConfig } from "./whatsapp-config";

export interface CrmConversation {
  id: string;
  contact_id: string;
  status: "open" | "pending" | "closed";
  name: string | null;
  phone: string;
  email: string | null;
  company: string | null;
  is_saved: boolean;
  tags: CrmTag[];
  last_message_text: string | null;
  last_message_at: string | null;
  unread_count: number;
}

export interface CrmMessage {
  id: string;
  sender_type: "customer" | "agent" | "bot";
  content_type: string;
  content_text: string | null;
  media_mime: string | null;
  media_filename: string | null;
  media_size: number | null;
  has_media: boolean;
  media_deleted: boolean;
  status: string;
  error_text: string | null;
  created_at: string;
}

type RawConversationRow = Omit<CrmConversation, "is_saved" | "tags"> & {
  is_saved: number;
  tags: string;
};

type RawMessageRow = {
  id: string;
  sender_type: "customer" | "agent" | "bot";
  content_type: string;
  content_text: string | null;
  media_id: string | null;
  media_key: string | null;
  media_mime: string | null;
  media_filename: string | null;
  media_size: number | null;
  media_deleted_at: string | null;
  status: string;
  error_text: string | null;
  created_at: string;
};

const WINDOW_MS = 24 * 60 * 60 * 1000;
const DEFAULT_CONV_LIMIT = 40;
const MAX_CONV_LIMIT = 100;
const DEFAULT_MSG_LIMIT = 40;
const MAX_MSG_LIMIT = 100;

function mapConversation(row: RawConversationRow): CrmConversation {
  return {
    ...row,
    is_saved: Boolean(row.is_saved),
    tags: JSON.parse(row.tags || "[]") as CrmTag[],
  };
}

function mapMessage(r: RawMessageRow): CrmMessage {
  return {
    id: r.id,
    sender_type: r.sender_type,
    content_type: r.content_type,
    content_text: r.content_text,
    media_mime: r.media_mime,
    media_filename: r.media_filename,
    media_size: r.media_size,
    has_media: Boolean((r.media_key || r.media_id) && !r.media_deleted_at),
    media_deleted: Boolean(r.media_deleted_at),
    status: r.status,
    error_text: r.error_text,
    created_at: r.created_at,
  };
}

const CONVERSATION_SELECT = `
  SELECT v.id, v.contact_id, v.status, c.name, c.phone, c.email, c.company,
    (c.created_by IS NOT NULL) AS is_saved,
    (SELECT json_group_array(json_object('id', t.id, 'name', t.name, 'color', t.color))
       FROM crm_contact_tags ct
       JOIN crm_tags t ON t.id = ct.tag_id AND t.account_id = ct.account_id
      WHERE ct.account_id = c.account_id AND ct.contact_id = c.id) AS tags,
    v.last_message_text, v.last_message_at, v.unread_count
  FROM crm_conversations v
  JOIN crm_contacts c ON c.account_id = v.account_id AND c.id = v.contact_id
`;

export async function listConversations(
  ctx: CrmContext,
  opts: { search?: string; filter?: string; limit?: number; offset?: number } = {}
) {
  const limit = Math.min(MAX_CONV_LIMIT, Math.max(1, Math.floor(opts.limit || DEFAULT_CONV_LIMIT)));
  const offset = Math.max(0, Math.floor(opts.offset || 0));
  const search = (opts.search ?? "").trim().slice(0, 60);
  const onlyUnsaved = opts.filter === "unsaved";

  const where = ["v.account_id = ?"];
  const params: unknown[] = [ctx.accountId];

  if (search) {
    where.push(
      `(instr(lower(coalesce(c.name,'')), lower(?)) > 0
        OR instr(c.phone, ?) > 0
        OR instr(lower(coalesce(c.email,'')), lower(?)) > 0
        OR EXISTS (
          SELECT 1 FROM crm_contact_tags ct
          JOIN crm_tags t ON t.id = ct.tag_id AND t.account_id = ct.account_id
          WHERE ct.account_id = c.account_id AND ct.contact_id = c.id
            AND instr(lower(t.name), lower(?)) > 0
        ))`
    );
    params.push(search, search, search, search);
  }
  if (onlyUnsaved) {
    where.push("c.created_by IS NULL");
  }

  const clause = where.join(" AND ");

  const [totalsRes, rowsRes] = await ctx.db.batch([
    ctx.db
      .prepare(
        `SELECT COUNT(*) AS all_total,
                COALESCE(SUM(CASE WHEN c.created_by IS NULL THEN 1 ELSE 0 END), 0) AS unsaved_total
         FROM crm_conversations v
         JOIN crm_contacts c ON c.account_id = v.account_id AND c.id = v.contact_id
         WHERE v.account_id = ?`
      )
      .bind(ctx.accountId),
    ctx.db
      .prepare(
        `${CONVERSATION_SELECT}
         WHERE ${clause}
         ORDER BY coalesce(v.last_message_at, v.created_at) DESC, v.id DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit + 1, offset),
  ]);

  const rawRows = rowsRes.results as unknown as RawConversationRow[];
  const hasMore = rawRows.length > limit;
  const conversations = rawRows.slice(0, limit).map(mapConversation);
  const totals = totalsRes.results[0] as { all_total: number; unsaved_total: number } | undefined;
  const total = Number(totals?.all_total ?? 0);
  const unsavedTotal = Number(totals?.unsaved_total ?? 0);

  return {
    conversations,
    total,
    unsavedTotal,
    hasMore,
    canManage: ctx.role === "owner",
  };
}

/** Abre o crea una conversación para un contacto existente (útil al entrar desde Contactos). */
export async function openConversationForContact(ctx: CrmContext, contactId: string) {
  const contact = await ctx.db
    .prepare("SELECT id FROM crm_contacts WHERE account_id = ? AND id = ?")
    .bind(ctx.accountId, contactId)
    .first<{ id: string }>();
  if (!contact) throw new CrmError("Contacto no encontrado.", 404);

  await ctx.db
    .prepare(
      `INSERT INTO crm_conversations (id, account_id, contact_id)
       VALUES (?, ?, ?)
       ON CONFLICT (account_id, contact_id) DO NOTHING`
    )
    .bind(crypto.randomUUID(), ctx.accountId, contactId)
    .run();

  const row = await ctx.db
    .prepare(`${CONVERSATION_SELECT} WHERE v.account_id = ? AND v.contact_id = ?`)
    .bind(ctx.accountId, contactId)
    .first<RawConversationRow>();

  if (!row) throw new CrmError("No se pudo abrir la conversación.", 500);
  return { conversation: mapConversation(row) };
}

async function getConversation(ctx: CrmContext, id: string) {
  const row = await ctx.db
    .prepare(
      `SELECT v.id, v.last_inbound_at, c.phone FROM crm_conversations v
       JOIN crm_contacts c ON c.account_id = v.account_id AND c.id = v.contact_id
       WHERE v.account_id = ? AND v.id = ?`
    )
    .bind(ctx.accountId, id)
    .first<{ id: string; last_inbound_at: string | null; phone: string }>();
  if (!row) throw new CrmError("Conversación no encontrada.", 404);
  return row;
}

/**
 * Devuelve mensajes paginados (por defecto últimos 40) + metadata de la conversación y conteo de archivos.
 * - `before` (+ `beforeId`): carga mensajes anteriores sin marcar no leídos ni repetir metadata pesada.
 * - Solo ejecuta UPDATE unread_count = 0 cuando realmente hay mensajes sin leer.
 */
export async function listMessages(
  ctx: CrmContext,
  conversationId: string,
  opts: { before?: string; beforeId?: string; limit?: number } = {}
) {
  const limit = Math.min(MAX_MSG_LIMIT, Math.max(1, Math.floor(opts.limit || DEFAULT_MSG_LIMIT)));
  const before = (opts.before ?? "").trim();
  const beforeId = (opts.beforeId ?? "").trim();

  if (before) {
    await getConversation(ctx, conversationId);
    const res = beforeId
      ? await ctx.db
          .prepare(
            `SELECT id, sender_type, content_type, content_text,
                    media_id, media_key, media_mime, media_filename, media_size, media_deleted_at,
                    status, error_text, created_at
             FROM crm_messages
             WHERE account_id = ? AND conversation_id = ?
               AND (created_at < ? OR (created_at = ? AND id < ?))
             ORDER BY created_at DESC, id DESC
             LIMIT ?`
          )
          .bind(ctx.accountId, conversationId, before, before, beforeId, limit + 1)
          .all<RawMessageRow>()
      : await ctx.db
          .prepare(
            `SELECT id, sender_type, content_type, content_text,
                    media_id, media_key, media_mime, media_filename, media_size, media_deleted_at,
                    status, error_text, created_at
             FROM crm_messages
             WHERE account_id = ? AND conversation_id = ? AND created_at < ?
             ORDER BY created_at DESC, id DESC
             LIMIT ?`
          )
          .bind(ctx.accountId, conversationId, before, limit + 1)
          .all<RawMessageRow>();

    const hasMore = res.results.length > limit;
    const messages = res.results.slice(0, limit).map(mapMessage).reverse();
    return { messages, hasMore, canManage: ctx.role === "owner" };
  }

  const [convRes, msgRes, mediaCountRes] = await ctx.db.batch([
    ctx.db
      .prepare(`${CONVERSATION_SELECT} WHERE v.account_id = ? AND v.id = ?`)
      .bind(ctx.accountId, conversationId),
    ctx.db
      .prepare(
        `SELECT id, sender_type, content_type, content_text,
                media_id, media_key, media_mime, media_filename, media_size, media_deleted_at,
                status, error_text, created_at
         FROM crm_messages
         WHERE account_id = ? AND conversation_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      )
      .bind(ctx.accountId, conversationId, limit + 1),
    ctx.db
      .prepare(
        `SELECT COUNT(*) AS total
         FROM crm_messages
         WHERE account_id = ? AND conversation_id = ?
           AND (media_key IS NOT NULL OR media_id IS NOT NULL)
           AND media_deleted_at IS NULL`
      )
      .bind(ctx.accountId, conversationId),
    ctx.db
      .prepare(
        `UPDATE crm_conversations
         SET unread_count = 0
         WHERE account_id = ? AND id = ? AND unread_count > 0`
      )
      .bind(ctx.accountId, conversationId),
  ]);

  const rawConv = (convRes.results as unknown as RawConversationRow[])[0];
  if (!rawConv) throw new CrmError("Conversación no encontrada.", 404);

  const rawMsgs = msgRes.results as unknown as RawMessageRow[];
  const hasMore = rawMsgs.length > limit;
  const messages = rawMsgs.slice(0, limit).map(mapMessage).reverse();
  const mediaCount = Number((mediaCountRes.results[0] as { total: number })?.total ?? 0);

  return {
    conversation: { ...mapConversation(rawConv), unread_count: 0 },
    messages,
    hasMore,
    mediaCount,
    canManage: ctx.role === "owner",
  };
}

export async function sendMessage(
  ctx: CrmContext,
  conversationId: string,
  body: Record<string, unknown>,
  encryptionKey: string | undefined
) {
  const content = typeof body.text === "string" ? body.text.trim() : "";
  if (!content || content.length > 4096) {
    throw new CrmError("Escribe un mensaje de hasta 4096 caracteres.");
  }
  const conversation = await getConversation(ctx, conversationId);
  const lastInbound = Date.parse(conversation.last_inbound_at ?? "");
  if (!(Date.now() - lastInbound < WINDOW_MS)) {
    throw new CrmError(
      "Pasaron más de 24 h desde el último mensaje del cliente: WhatsApp solo permite plantillas.",
      409
    );
  }
  const config = await findConfig(ctx.db, ctx.accountId);
  if (!config) throw new CrmError("WhatsApp aún no está configurado.", 409);
  const token = await decryptSecret(config.access_token, encryptionKey);

  // Se guarda antes de enviar para que un fallo quede visible en el hilo.
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await ctx.db
    .prepare(
      `INSERT INTO crm_messages (id, account_id, conversation_id, sender_type, sender_id,
         content_text, status, created_at)
       VALUES (?, ?, ?, 'agent', ?, ?, 'sending', ?)`
    )
    .bind(id, ctx.accountId, conversationId, ctx.userId, content, now)
    .run();

  let waId: string;
  try {
    waId = await sendText(config.phone_number_id, token, conversation.phone, content);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Error de envío.";
    await ctx.db
      .prepare(
        "UPDATE crm_messages SET status = 'failed', error_text = ? WHERE account_id = ? AND id = ?"
      )
      .bind(reason, ctx.accountId, id)
      .run();
    throw new CrmError(reason, 502);
  }

  await ctx.db.batch([
    ctx.db
      .prepare(
        "UPDATE crm_messages SET status = 'sent', wa_message_id = ? WHERE account_id = ? AND id = ?"
      )
      .bind(waId, ctx.accountId, id),
    ctx.db
      .prepare(
        `UPDATE crm_conversations SET last_message_text = ?, last_message_at = ?
         WHERE account_id = ? AND id = ?`
      )
      .bind(content.slice(0, 200), now, ctx.accountId, conversationId),
  ]);
  return { id };
}

const IMAGE_MIMES = new Set(["image/jpeg", "image/png"]);
const AUDIO_MIMES = new Set(["audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/amr"]);
const VIDEO_MIMES = new Set(["video/mp4", "video/3gpp"]);

const MEDIA_FALLBACK_LABEL: Record<OutboundMediaType, string> = {
  image: "📷 Imagen",
  audio: "🎤 Audio",
  video: "🎬 Video",
  document: "📄 Documento",
};

function resolveOutboundMedia(file: File): {
  type: OutboundMediaType;
  mime: string;
  maxBytes: number;
  filename: string;
} {
  const rawBase = (file.type || "").split(";")[0].trim().toLowerCase();
  const ext = (file.name.split(".").pop() || "").toLowerCase();

  let mime = rawBase;
  if (mime === "image/jpg") mime = "image/jpeg";
  if (mime === "audio/x-m4a" || mime === "audio/m4a" || (!mime && ext === "m4a")) mime = "audio/mp4";
  if (mime === "audio/mp3" || (!mime && ext === "mp3")) mime = "audio/mpeg";
  if (mime === "audio/opus" || (!mime && (ext === "ogg" || ext === "opus"))) mime = "audio/ogg";
  if (!mime && (ext === "jpg" || ext === "jpeg")) mime = "image/jpeg";
  if (!mime && ext === "png") mime = "image/png";
  if (!mime && ext === "mp4") mime = "video/mp4";
  if (!mime && ext === "pdf") mime = "application/pdf";
  if (!mime) mime = "application/octet-stream";

  if (mime === "audio/webm" || mime === "video/webm") {
    throw new CrmError(
      "WhatsApp no admite archivos WebM. Sube audio en OGG, MP3, M4A o AAC (o video MP4)."
    );
  }

  let type: OutboundMediaType;
  let maxBytes: number;
  if (IMAGE_MIMES.has(mime)) {
    type = "image";
    maxBytes = 5 * 1024 * 1024;
  } else if (AUDIO_MIMES.has(mime)) {
    type = "audio";
    maxBytes = 16 * 1024 * 1024;
  } else if (VIDEO_MIMES.has(mime)) {
    type = "video";
    maxBytes = 16 * 1024 * 1024;
  } else {
    type = "document";
    maxBytes = MAX_MEDIA_BYTES;
  }

  const filename = safeDownloadFilename(file.name, mime, type);
  return { type, mime, maxBytes, filename };
}

/** Sube un archivo a R2 + Meta y lo envía por WhatsApp dentro de la ventana de 24 h. */
export async function sendMedia(
  ctx: CrmContext,
  conversationId: string,
  formData: FormData,
  encryptionKey: string | undefined
) {
  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File) || fileEntry.size <= 0) {
    throw new CrmError("Selecciona o arrastra un archivo para enviar.");
  }

  const captionRaw = formData.get("caption");
  const caption = typeof captionRaw === "string" ? captionRaw.trim().slice(0, 1024) : "";
  const voiceFlag = formData.get("voice") === "1" || formData.get("voice") === "true";

  const { type, mime, maxBytes, filename } = resolveOutboundMedia(fileEntry);
  if (fileEntry.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    throw new CrmError(`El archivo supera el límite permitido por WhatsApp (${mb} MB).`);
  }

  const conversation = await getConversation(ctx, conversationId);
  const lastInbound = Date.parse(conversation.last_inbound_at ?? "");
  if (!(Date.now() - lastInbound < WINDOW_MS)) {
    throw new CrmError(
      "Pasaron más de 24 h desde el último mensaje del cliente: WhatsApp solo permite plantillas.",
      409
    );
  }

  const config = await findConfig(ctx.db, ctx.accountId);
  if (!config) throw new CrmError("WhatsApp aún no está configurado.", 409);
  const token = await decryptSecret(config.access_token, encryptionKey);

  const bytes = await fileEntry.arrayBuffer();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const key = ctx.media ? mediaObjectKey(ctx.accountId, conversationId, id) : null;
  const displayText = caption || (type === "document" ? filename : MEDIA_FALLBACK_LABEL[type]);
  const isVoiceNote = type === "audio" && voiceFlag && mime === "audio/ogg";

  if (ctx.media && key) {
    await ctx.media.put(key, bytes, {
      httpMetadata: { contentType: mime },
      customMetadata: {
        accountId: ctx.accountId,
        conversationId,
        messageId: id,
      },
    });
  }

  await ctx.db
    .prepare(
      `INSERT INTO crm_messages (id, account_id, conversation_id, sender_type, sender_id,
         content_type, content_text, media_key, media_mime, media_filename, media_size,
         status, created_at)
       VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?, ?, ?, 'sending', ?)`
    )
    .bind(
      id,
      ctx.accountId,
      conversationId,
      ctx.userId,
      type,
      displayText,
      key,
      mime,
      filename,
      bytes.byteLength,
      now
    )
    .run();

  let metaMediaId: string;
  let waId: string;
  try {
    metaMediaId = await uploadMediaToMeta(config.phone_number_id, token, bytes, mime, filename);
    waId = await sendMediaMessage(config.phone_number_id, token, conversation.phone, {
      type,
      mediaId: metaMediaId,
      caption: type === "audio" ? undefined : caption || undefined,
      filename: type === "document" ? filename : undefined,
      voice: isVoiceNote,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Error al enviar el archivo.";
    await ctx.db
      .prepare(
        "UPDATE crm_messages SET status = 'failed', error_text = ? WHERE account_id = ? AND id = ?"
      )
      .bind(reason, ctx.accountId, id)
      .run();
    throw new CrmError(reason, 502);
  }

  await ctx.db.batch([
    ctx.db
      .prepare(
        "UPDATE crm_messages SET status = 'sent', wa_message_id = ?, media_id = ? WHERE account_id = ? AND id = ?"
      )
      .bind(waId, metaMediaId, ctx.accountId, id),
    ctx.db
      .prepare(
        `UPDATE crm_conversations SET last_message_text = ?, last_message_at = ?
         WHERE account_id = ? AND id = ?`
      )
      .bind(displayText.slice(0, 200), now, ctx.accountId, conversationId),
  ]);

  return { id, type };
}

/** Envía el indicador "escribiendo..." al WhatsApp del cliente (dura hasta 25 s o hasta responder). */
export async function notifyTypingToCustomer(
  ctx: CrmContext,
  conversationId: string,
  encryptionKey: string | undefined
) {
  await getConversation(ctx, conversationId);
  const lastInbound = await ctx.db
    .prepare(
      `SELECT wa_message_id FROM crm_messages
       WHERE account_id = ? AND conversation_id = ?
         AND sender_type = 'customer' AND wa_message_id IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(ctx.accountId, conversationId)
    .first<{ wa_message_id: string }>();

  if (!lastInbound?.wa_message_id) return { sent: false };

  const config = await findConfig(ctx.db, ctx.accountId);
  if (!config) return { sent: false };

  const token = await decryptSecret(config.access_token, encryptionKey);
  try {
    await sendTypingIndicator(config.phone_number_id, token, lastInbound.wa_message_id);
    return { sent: true };
  } catch (err) {
    console.warn("[crm typing]", err);
    return { sent: false };
  }
}

/**
 * Elimina un mensaje específico del CRM (solo admin) y limpia su archivo en R2 si ya no tiene referencias.
 * Recalcula la vista previa (last_message_text / last_message_at / last_inbound_at) de la conversación.
 * Nota: Meta Cloud API no permite borrar mensajes del celular del cliente; solo se elimina del CRM.
 */
export async function deleteMessage(ctx: CrmContext, messageId: string, request?: Request) {
  const row = await ctx.db
    .prepare(
      `SELECT id, conversation_id, content_type, media_key
       FROM crm_messages
       WHERE account_id = ? AND id = ?`
    )
    .bind(ctx.accountId, messageId)
    .first<{
      id: string;
      conversation_id: string;
      content_type: string;
      media_key: string | null;
    }>();

  if (!row) throw new CrmError("Mensaje no encontrado.", 404);

  await ctx.db
    .prepare("DELETE FROM crm_messages WHERE account_id = ? AND id = ?")
    .bind(ctx.accountId, messageId)
    .run();

  if (row.media_key) {
    await deleteUnreferencedR2Keys(ctx.db, ctx.media, ctx.accountId, [row.media_key]);
  }

  const [latestMsg, latestInbound] = await ctx.db.batch([
    ctx.db
      .prepare(
        `SELECT content_text, created_at
         FROM crm_messages
         WHERE account_id = ? AND conversation_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 1`
      )
      .bind(ctx.accountId, row.conversation_id),
    ctx.db
      .prepare(
        `SELECT created_at
         FROM crm_messages
         WHERE account_id = ? AND conversation_id = ? AND sender_type = 'customer'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`
      )
      .bind(ctx.accountId, row.conversation_id),
  ]);

  const last = (latestMsg.results as unknown as { content_text: string | null; created_at: string }[])[0];
  const lastIn = (latestInbound.results as unknown as { created_at: string }[])[0];

  await ctx.db
    .prepare(
      `UPDATE crm_conversations
       SET last_message_text = ?,
           last_message_at = ?,
           last_inbound_at = ?
       WHERE account_id = ? AND id = ?`
    )
    .bind(
      last?.content_text ? last.content_text.slice(0, 200) : null,
      last?.created_at ?? null,
      lastIn?.created_at ?? null,
      ctx.accountId,
      row.conversation_id
    )
    .run();

  await recordAuditLog(ctx.db, {
    userId: ctx.userId,
    action: "crm.delete_message",
    entityType: "crm_message",
    entityId: messageId,
    details: { conversationId: row.conversation_id, contentType: row.content_type },
    request,
  });

  return {
    success: true,
    conversationId: row.conversation_id,
    lastMessageText: last?.content_text ? last.content_text.slice(0, 200) : null,
    lastMessageAt: last?.created_at ?? null,
  };
}

/**
 * Elimina una conversación completa y todos sus mensajes del CRM (solo admin),
 * limpiando también los archivos multimedia en Cloudflare R2.
 * Conserva el contacto en crm_contacts (con sus etiquetas y notas).
 */
export async function deleteConversation(ctx: CrmContext, conversationId: string, request?: Request) {
  const conv = await ctx.db
    .prepare(
      `SELECT v.id, v.contact_id, c.phone, c.name
       FROM crm_conversations v
       JOIN crm_contacts c ON c.account_id = v.account_id AND c.id = v.contact_id
       WHERE v.account_id = ? AND v.id = ?`
    )
    .bind(ctx.accountId, conversationId)
    .first<{ id: string; contact_id: string; phone: string; name: string | null }>();

  if (!conv) throw new CrmError("Conversación no encontrada.", 404);

  const mediaRes = await ctx.db
    .prepare(
      `SELECT media_key
       FROM crm_messages
       WHERE account_id = ? AND conversation_id = ? AND media_key IS NOT NULL`
    )
    .bind(ctx.accountId, conversationId)
    .all<{ media_key: string }>();

  const keys = mediaRes.results.map((r) => r.media_key).filter(Boolean);

  // ON DELETE CASCADE elimina los crm_messages asociados a esta conversación.
  await ctx.db
    .prepare("DELETE FROM crm_conversations WHERE account_id = ? AND id = ?")
    .bind(ctx.accountId, conversationId)
    .run();

  if (keys.length > 0) {
    await deleteUnreferencedR2Keys(ctx.db, ctx.media, ctx.accountId, keys);
  }

  await recordAuditLog(ctx.db, {
    userId: ctx.userId,
    action: "crm.delete_conversation",
    entityType: "crm_conversation",
    entityId: conversationId,
    details: { contactId: conv.contact_id, phone: conv.phone, mediaKeysChecked: keys.length },
    request,
  });

  return { success: true, deletedId: conversationId };
}
