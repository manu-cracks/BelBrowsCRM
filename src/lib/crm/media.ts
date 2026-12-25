import type { AppEnv } from "../cloudflare";
import { CrmError, type CrmContext } from "./context";
import { decryptSecret } from "./crypto";
import { downloadMediaBinary, getMediaInfo } from "./meta";
import { findConfig } from "./whatsapp-config";

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/amr": "amr",
  "audio/webm": "webm",
  "audio/wav": "wav",
  "video/mp4": "mp4",
  "video/3gpp": "3gp",
  "video/webm": "webm",
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt",
};

const SAFE_INLINE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/amr",
  "audio/webm",
  "audio/wav",
  "video/mp4",
  "video/3gpp",
  "video/webm",
  "application/pdf",
]);

export interface PendingMedia {
  accountId: string;
  conversationId: string;
  messageId: string;
  mediaId: string;
  mediaMime: string | null;
  mediaFilename: string | null;
}

export interface StorageMediaItem {
  id: string;
  conversation_id: string;
  content_type: string;
  content_text: string | null;
  media_mime: string | null;
  media_filename: string | null;
  media_size: number | null;
  in_r2: boolean;
  created_at: string;
}

export interface StorageConversationGroup {
  conversation_id: string;
  contact_id: string;
  name: string | null;
  phone: string;
  file_count: number;
  total_bytes: number;
  last_media_at: string;
  files: StorageMediaItem[];
}

function baseMime(mime: string | null | undefined): string {
  return (mime ?? "application/octet-stream").split(";")[0].trim().toLowerCase();
}

export function mediaObjectKey(accountId: string, conversationId: string, messageId: string): string {
  return `${accountId}/${conversationId}/${messageId}`;
}

export function safeDownloadFilename(
  rawFilename: string | null | undefined,
  mime: string | null | undefined,
  contentType: string
): string {
  const cleaned = (rawFilename ?? "")
    .replace(/[\r\n"\\/]+/g, "_")
    .replace(/[^\x20-\x7E]/g, "_")
    .trim()
    .slice(0, 120);
  if (cleaned) return cleaned;
  const ext = EXT_BY_MIME[baseMime(mime)] ?? "bin";
  const prefix =
    contentType === "image"
      ? "imagen"
      : contentType === "audio"
        ? "audio"
        : contentType === "sticker"
          ? "sticker"
          : contentType === "video"
            ? "video"
            : "archivo";
  return `${prefix}.${ext}`;
}

function parseByteRange(header: string | null, totalSize: number): { start: number; end: number } | null {
  if (!header || totalSize <= 0) return null;
  const match = header.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;
  const [, startStr, endStr] = match;
  let start = startStr ? Number(startStr) : 0;
  let end = endStr ? Number(endStr) : totalSize - 1;
  if (!startStr && endStr) {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || end < start) {
    return null;
  }
  return { start, end: Math.min(end, totalSize - 1) };
}

function buildMediaHeaders(
  mime: string,
  filename: string,
  contentType: string,
  forceDownload: boolean,
  length: number,
  range?: { start: number; end: number; total: number }
): Headers {
  const headers = new Headers();
  const normalizedBase = baseMime(mime);
  const inlineAllowed = !forceDownload && SAFE_INLINE_MIMES.has(normalizedBase);
  headers.set("Content-Type", inlineAllowed ? mime : "application/octet-stream");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "private, max-age=86400");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Length", String(length));
  const safeName = safeDownloadFilename(filename, mime, contentType);
  headers.set(
    "Content-Disposition",
    `${inlineAllowed ? "inline" : "attachment"}; filename="${safeName}"`
  );
  if (range) {
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${range.total}`);
  }
  return headers;
}

/** Descarga un archivo desde Meta y lo guarda permanentemente en Cloudflare R2. */
export async function mirrorMessageMedia(env: AppEnv, item: PendingMedia) {
  const config = await findConfig(env.DB, item.accountId);
  if (!config) throw new CrmError("WhatsApp no configurado.", 409);
  const token = await decryptSecret(config.access_token, env.ENCRYPTION_KEY);
  const info = await getMediaInfo(item.mediaId, token);
  const { bytes, contentType } = await downloadMediaBinary(info.url, token, MAX_MEDIA_BYTES);
  const mime = info.mime_type || contentType || item.mediaMime || "application/octet-stream";
  const size = bytes.byteLength;
  const key = mediaObjectKey(item.accountId, item.conversationId, item.messageId);

  if (env.MEDIA) {
    await env.MEDIA.put(key, bytes, {
      httpMetadata: { contentType: mime },
      customMetadata: {
        accountId: item.accountId,
        conversationId: item.conversationId,
        messageId: item.messageId,
      },
    });
    const updated = await env.DB.prepare(
      `UPDATE crm_messages
         SET media_key = ?, media_mime = ?, media_filename = COALESCE(media_filename, ?), media_size = ?
       WHERE account_id = ? AND id = ? AND media_deleted_at IS NULL`
    )
      .bind(key, mime, item.mediaFilename, size, item.accountId, item.messageId)
      .run();
    // Si el admin borró el archivo mientras se descargaba, limpiamos el objeto recién subido.
    if (!updated.meta.changes) {
      await env.MEDIA.delete(key).catch(() => {});
      throw new CrmError("Archivo eliminado del almacenamiento.", 410);
    }
  }

  return { bytes, mime, size, key };
}

export async function mirrorPendingBatch(env: AppEnv, items: PendingMedia[]) {
  for (const item of items) {
    try {
      await mirrorMessageMedia(env, item);
    } catch (err) {
      console.error("[crm media mirror]", item.messageId, err);
    }
  }
}

interface MediaMessageRow {
  id: string;
  conversation_id: string;
  content_type: string;
  media_id: string | null;
  media_key: string | null;
  media_mime: string | null;
  media_filename: string | null;
  media_size: number | null;
  media_deleted_at: string | null;
}

/** Sirve el archivo de un mensaje (desde R2, o descargándolo de Meta bajo demanda si aún no se guardó). */
export async function serveMessageMedia(
  ctx: CrmContext,
  env: AppEnv,
  messageId: string,
  request: Request
): Promise<Response> {
  const row = await ctx.db
    .prepare(
      `SELECT id, conversation_id, content_type, media_id, media_key, media_mime,
              media_filename, media_size, media_deleted_at
         FROM crm_messages
        WHERE account_id = ? AND id = ?`
    )
    .bind(ctx.accountId, messageId)
    .first<MediaMessageRow>();

  if (!row) throw new CrmError("Mensaje no encontrado.", 404);
  if (row.media_deleted_at) throw new CrmError("Archivo eliminado del almacenamiento.", 410);
  if (!row.media_key && !row.media_id) throw new CrmError("Este mensaje no tiene archivo.", 404);

  const forceDownload = new URL(request.url).searchParams.get("download") === "1";
  const rangeHeader = request.headers.get("range");

  // 1) Intentar leer desde Cloudflare R2
  if (row.media_key && env.MEDIA) {
    const head = rangeHeader ? await env.MEDIA.head(row.media_key) : null;
    if (rangeHeader && head) {
      const parsed = parseByteRange(rangeHeader, head.size);
      if (parsed) {
        const length = parsed.end - parsed.start + 1;
        const partial = await env.MEDIA.get(row.media_key, {
          range: { offset: parsed.start, length },
        });
        if (partial?.body) {
          const mime =
            row.media_mime || partial.httpMetadata?.contentType || "application/octet-stream";
          const headers = buildMediaHeaders(
            mime,
            row.media_filename ?? "",
            row.content_type,
            forceDownload,
            length,
            { start: parsed.start, end: parsed.end, total: head.size }
          );
          return new Response(partial.body, { status: 206, headers });
        }
      }
    }

    const obj = await env.MEDIA.get(row.media_key);
    if (obj?.body) {
      const mime = row.media_mime || obj.httpMetadata?.contentType || "application/octet-stream";
      const headers = buildMediaHeaders(
        mime,
        row.media_filename ?? "",
        row.content_type,
        forceDownload,
        obj.size
      );
      return new Response(obj.body, { status: 200, headers });
    }
  }

  // 2) Respaldo bajo demanda desde Meta (y guardado automático en R2)
  if (!row.media_id) {
    throw new CrmError("Archivo no disponible en el almacenamiento.", 404);
  }
  const mirrored = await mirrorMessageMedia(env, {
    accountId: ctx.accountId,
    conversationId: row.conversation_id,
    messageId: row.id,
    mediaId: row.media_id,
    mediaMime: row.media_mime,
    mediaFilename: row.media_filename,
  });

  const parsed = parseByteRange(rangeHeader, mirrored.bytes.byteLength);
  if (parsed) {
    const slice = mirrored.bytes.slice(parsed.start, parsed.end + 1);
    const headers = buildMediaHeaders(
      mirrored.mime,
      row.media_filename ?? "",
      row.content_type,
      forceDownload,
      slice.byteLength,
      { start: parsed.start, end: parsed.end, total: mirrored.bytes.byteLength }
    );
    return new Response(slice, { status: 206, headers });
  }

  const headers = buildMediaHeaders(
    mirrored.mime,
    row.media_filename ?? "",
    row.content_type,
    forceDownload,
    mirrored.bytes.byteLength
  );
  return new Response(mirrored.bytes, { status: 200, headers });
}

async function deleteR2Keys(bucket: R2Bucket | undefined, keys: string[]) {
  if (!bucket || keys.length === 0) return;
  for (let i = 0; i < keys.length; i += 500) {
    await bucket.delete(keys.slice(i, i + 500));
  }
}

export async function deleteUnreferencedR2Keys(
  db: D1Database,
  bucket: R2Bucket | undefined,
  accountId: string,
  keys: string[]
) {
  if (!bucket || keys.length === 0) return;
  const unique = [...new Set(keys)];
  const stillReferenced = new Set<string>();

  // Consultar por lotes con IN (...) en lugar de N+1 queries individuales
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const placeholders = chunk.map(() => "?").join(",");
    const res = await db
      .prepare(
        `SELECT media_key AS k FROM crm_messages
          WHERE account_id = ? AND media_key IN (${placeholders}) AND media_deleted_at IS NULL
         UNION
         SELECT header_media_key AS k FROM crm_campaigns
          WHERE account_id = ? AND header_media_key IN (${placeholders}) AND status = 'running'`
      )
      .bind(accountId, ...chunk, accountId, ...chunk)
      .all<{ k: string }>();
    for (const row of res.results) {
      if (row.k) stillReferenced.add(row.k);
    }
  }

  const toDelete = unique.filter((k) => !stillReferenced.has(k));
  await deleteR2Keys(bucket, toDelete);
}

/** Elimina un archivo individual de R2 y lo marca como eliminado en D1. */
export async function deleteMessageMedia(ctx: CrmContext, messageId: string) {
  const row = await ctx.db
    .prepare(
      `SELECT id, media_key, media_id, media_size, media_deleted_at
         FROM crm_messages
        WHERE account_id = ? AND id = ?`
    )
    .bind(ctx.accountId, messageId)
    .first<{
      id: string;
      media_key: string | null;
      media_id: string | null;
      media_size: number | null;
      media_deleted_at: string | null;
    }>();

  if (!row) throw new CrmError("Mensaje no encontrado.", 404);
  if (!row.media_key && !row.media_id && !row.media_deleted_at) {
    throw new CrmError("Este mensaje no tiene archivo adjunto.", 400);
  }

  await ctx.db
    .prepare(
      `UPDATE crm_messages
          SET media_key = NULL,
              media_id = NULL,
              media_size = NULL,
              media_deleted_at = COALESCE(media_deleted_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        WHERE account_id = ? AND id = ?`
    )
    .bind(ctx.accountId, messageId)
    .run();

  if (row.media_key) {
    await deleteUnreferencedR2Keys(ctx.db, ctx.media, ctx.accountId, [row.media_key]);
  }

  return {
    success: true,
    freedBytes: row.media_size ?? 0,
    deletedFromStorage: Boolean(row.media_key),
  };
}

/** Elimina todos los archivos multimedia de una conversación en R2 y D1 (conservando el historial de chat). */
export async function deleteConversationMedia(ctx: CrmContext, conversationId: string) {
  const exists = await ctx.db
    .prepare("SELECT id FROM crm_conversations WHERE account_id = ? AND id = ?")
    .bind(ctx.accountId, conversationId)
    .first();
  if (!exists) throw new CrmError("Conversación no encontrada.", 404);

  const res = await ctx.db
    .prepare(
      `SELECT id, media_key, media_size
         FROM crm_messages
        WHERE account_id = ? AND conversation_id = ?
          AND (media_key IS NOT NULL OR media_id IS NOT NULL)
          AND media_deleted_at IS NULL`
    )
    .bind(ctx.accountId, conversationId)
    .all<{ id: string; media_key: string | null; media_size: number | null }>();

  const keys = res.results
    .map((r) => r.media_key)
    .filter((k): k is string => typeof k === "string" && k.length > 0);
  const freedBytes = res.results.reduce((acc, r) => acc + (r.media_size ?? 0), 0);

  if (res.results.length > 0) {
    await ctx.db
      .prepare(
        `UPDATE crm_messages
            SET media_key = NULL,
                media_id = NULL,
                media_size = NULL,
                media_deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
          WHERE account_id = ? AND conversation_id = ?
            AND (media_key IS NOT NULL OR media_id IS NOT NULL)
            AND media_deleted_at IS NULL`
      )
      .bind(ctx.accountId, conversationId)
      .run();
  }

  await deleteUnreferencedR2Keys(ctx.db, ctx.media, ctx.accountId, keys);

  return {
    success: true,
    deletedFiles: res.results.length,
    deletedFromStorage: keys.length,
    freedBytes,
  };
}

/** Limpia objetos R2 antes de eliminar un contacto (evita archivos huérfanos en storage). */
export async function deleteContactMediaKeys(
  db: D1Database,
  media: R2Bucket | undefined,
  accountId: string,
  contactId: string
) {
  const res = await db
    .prepare(
      `SELECT m.media_key
         FROM crm_messages m
         JOIN crm_conversations v ON v.account_id = m.account_id AND v.id = m.conversation_id
        WHERE m.account_id = ? AND v.contact_id = ? AND m.media_key IS NOT NULL`
    )
    .bind(accountId, contactId)
    .all<{ media_key: string }>();
  const keys = [...new Set(res.results.map((r) => r.media_key).filter(Boolean))];
  if (!media || keys.length === 0) return;
  const toDelete: string[] = [];
  for (const key of keys) {
    const usedElsewhere = await db
      .prepare(
        `SELECT 1
           FROM crm_messages m
           JOIN crm_conversations v ON v.account_id = m.account_id AND v.id = m.conversation_id
          WHERE m.account_id = ? AND m.media_key = ? AND v.contact_id != ?
            AND m.media_deleted_at IS NULL
          LIMIT 1`
      )
      .bind(accountId, key, contactId)
      .first();
    if (!usedElsewhere) toDelete.push(key);
  }
  await deleteR2Keys(media, toDelete);
}

/** Lista los archivos almacenados agrupados por conversación para el panel admin. */
export async function listStorageByConversation(ctx: CrmContext) {
  const res = await ctx.db
    .prepare(
      `SELECT m.id, m.conversation_id, m.content_type, m.content_text, m.media_key,
              m.media_mime, m.media_filename, m.media_size, m.created_at,
              v.contact_id, c.name, c.phone
         FROM crm_messages m
         JOIN crm_conversations v ON v.account_id = m.account_id AND v.id = m.conversation_id
         JOIN crm_contacts c ON c.account_id = v.account_id AND c.id = v.contact_id
        WHERE m.account_id = ?
          AND (m.media_key IS NOT NULL OR m.media_id IS NOT NULL)
          AND m.media_deleted_at IS NULL
        ORDER BY m.created_at DESC
        LIMIT 500`
    )
    .bind(ctx.accountId)
    .all<{
      id: string;
      conversation_id: string;
      content_type: string;
      content_text: string | null;
      media_key: string | null;
      media_mime: string | null;
      media_filename: string | null;
      media_size: number | null;
      created_at: string;
      contact_id: string;
      name: string | null;
      phone: string;
    }>();

  const groups = new Map<string, StorageConversationGroup>();
  let totalBytes = 0;

  for (const row of res.results) {
    const size = row.media_size ?? 0;
    totalBytes += size;
    let group = groups.get(row.conversation_id);
    if (!group) {
      group = {
        conversation_id: row.conversation_id,
        contact_id: row.contact_id,
        name: row.name,
        phone: row.phone,
        file_count: 0,
        total_bytes: 0,
        last_media_at: row.created_at,
        files: [],
      };
      groups.set(row.conversation_id, group);
    }
    group.file_count += 1;
    group.total_bytes += size;
    group.files.push({
      id: row.id,
      conversation_id: row.conversation_id,
      content_type: row.content_type,
      content_text: row.content_text,
      media_mime: row.media_mime,
      media_filename: row.media_filename,
      media_size: row.media_size,
      in_r2: Boolean(row.media_key),
      created_at: row.created_at,
    });
  }

  return {
    totalFiles: res.results.length,
    totalBytes,
    conversations: Array.from(groups.values()),
  };
}
