import { CrmError, type CrmContext } from "./context";
import { decryptSecret } from "./crypto";
import { MAX_MEDIA_BYTES, mediaObjectKey, safeDownloadFilename } from "./media";
import {
  listMessageTemplates,
  MetaError,
  sendTemplateMessage,
  uploadMediaToMeta,
  type MetaTemplateRaw,
} from "./meta";
import { findConfig } from "./whatsapp-config";

export const CONTACT_NAME_TOKEN = "{{contact.name}}";
const DEFAULT_BATCH_SIZE = 15;
const MAX_CAMPAIGN_RECIPIENTS = 500;

export interface ParsedTemplate {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  headerType: "IMAGE" | "VIDEO" | "DOCUMENT" | "TEXT" | null;
  headerText: string | null;
  bodyText: string;
  footerText: string | null;
  buttons: { type: string; text: string }[];
  variableCount: number;
}

export interface CrmCampaignSummary {
  id: string;
  name: string;
  template_name: string;
  template_language: string;
  template_category: string | null;
  header_type: string | null;
  target_scope: "saved" | "all" | "tag";
  target_tag_name: string | null;
  status: "draft" | "running" | "completed" | "failed";
  total_recipients: number;
  pending_count: number;
  sent_count: number;
  delivered_count: number;
  read_count: number;
  failed_count: number;
  created_at: string;
  completed_at: string | null;
}

export interface CrmCampaignRecipientRow {
  id: string;
  contact_id: string;
  phone: string;
  contact_name: string | null;
  status: string;
  delivery_status: string | null;
  error_text: string | null;
  sent_at: string | null;
}

function parseMetaTemplate(raw: MetaTemplateRaw): ParsedTemplate {
  const comps = raw.components ?? [];
  const header = comps.find((c) => c.type === "HEADER");
  const body = comps.find((c) => c.type === "BODY");
  const footer = comps.find((c) => c.type === "FOOTER");
  const buttonsComp = comps.find((c) => c.type === "BUTTONS");

  const bodyText = body?.text ?? "";
  let variableCount = 0;
  for (const match of bodyText.matchAll(/\{\{(\d+)\}\}/g)) {
    const idx = Number(match[1]);
    if (Number.isFinite(idx) && idx > variableCount) variableCount = idx;
  }

  const format = header?.format;
  const headerType =
    format === "IMAGE" || format === "VIDEO" || format === "DOCUMENT" || format === "TEXT"
      ? format
      : null;

  return {
    id: raw.id,
    name: raw.name,
    status: raw.status,
    category: raw.category,
    language: raw.language,
    headerType,
    headerText: headerType === "TEXT" ? (header?.text ?? null) : null,
    bodyText,
    footerText: footer?.text ?? null,
    buttons: (buttonsComp?.buttons ?? []).map((b) => ({ type: b.type, text: b.text })),
    variableCount,
  };
}

/** Obtiene las plantillas actuales desde tu WABA en Meta. */
export async function fetchTemplates(ctx: CrmContext, encryptionKey: string | undefined) {
  const config = await findConfig(ctx.db, ctx.accountId);
  if (!config) throw new CrmError("WhatsApp aún no está configurado.", 409);
  const token = await decryptSecret(config.access_token, encryptionKey);
  try {
    const res = await listMessageTemplates(config.waba_id, token);
    const rank = (status: string) =>
      status === "APPROVED" ? 0 : status === "PENDING" ? 1 : 2;
    const templates = (res.data ?? [])
      .map(parseMetaTemplate)
      .sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));
    return { templates, wabaId: config.waba_id };
  } catch (err) {
    if (err instanceof MetaError) throw new CrmError(err.message, 502);
    throw err;
  }
}

function sanitizeTemplateParam(raw: string, contactName: string | null | undefined): string {
  const firstName = (contactName ?? "").trim().split(/\s+/)[0] || "amiga";
  const replaced = raw.replaceAll(CONTACT_NAME_TOKEN, firstName);
  const cleaned = replaced
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {5,}/g, "    ")
    .trim()
    .slice(0, 1000);
  return cleaned || firstName;
}

function renderTemplateBody(bodyText: string, resolvedParams: string[]): string {
  return bodyText.replace(/\{\{(\d+)\}\}/g, (_match, numStr) => {
    const idx = Number(numStr) - 1;
    return resolvedParams[idx] ?? "";
  });
}

function validateHeaderUpload(
  file: File,
  headerType: "IMAGE" | "VIDEO" | "DOCUMENT"
): { mime: string; filename: string; maxBytes: number } {
  const rawBase = (file.type || "").split(";")[0].trim().toLowerCase();
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  let mime = rawBase === "image/jpg" ? "image/jpeg" : rawBase;
  if (!mime && (ext === "jpg" || ext === "jpeg")) mime = "image/jpeg";
  if (!mime && ext === "png") mime = "image/png";
  if (!mime && ext === "mp4") mime = "video/mp4";
  if (!mime && ext === "pdf") mime = "application/pdf";
  if (!mime) mime = "application/octet-stream";

  if (headerType === "IMAGE") {
    if (mime !== "image/jpeg" && mime !== "image/png") {
      throw new CrmError("La cabecera de imagen debe ser JPG o PNG (máx. 5 MB).");
    }
    return { mime, filename: safeDownloadFilename(file.name, mime, "image"), maxBytes: 5 * 1024 * 1024 };
  }
  if (headerType === "VIDEO") {
    if (mime !== "video/mp4" && mime !== "video/3gpp") {
      throw new CrmError("La cabecera de video debe ser MP4 o 3GP (máx. 16 MB).");
    }
    return { mime, filename: safeDownloadFilename(file.name, mime, "video"), maxBytes: 16 * 1024 * 1024 };
  }
  return { mime, filename: safeDownloadFilename(file.name, mime, "document"), maxBytes: MAX_MEDIA_BYTES };
}

function buildAudienceWhere(accountId: string, scope: string, tagId: string) {
  const where = ["c.account_id = ?"];
  const params: unknown[] = [accountId];
  if (scope === "saved") {
    where.push("c.created_by IS NOT NULL");
  } else if (scope === "tag") {
    if (!tagId) throw new CrmError("Selecciona una etiqueta para la campaña.");
    where.push(
      `EXISTS (SELECT 1 FROM crm_contact_tags ct
        WHERE ct.account_id = c.account_id AND ct.contact_id = c.id AND ct.tag_id = ?)`
    );
    params.push(tagId);
  }
  return { clause: where.join(" AND "), params };
}

/** Calcula cuántos contactos recibirán la campaña y cuántos están excluidos por baja (opt-out). */
export async function previewAudience(
  ctx: CrmContext,
  opts: { scope: string; tagId: string }
) {
  const scope = opts.scope === "all" || opts.scope === "tag" ? opts.scope : "saved";
  const { clause, params } = buildAudienceWhere(ctx.accountId, scope, opts.tagId);
  const row = await ctx.db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN c.opt_out_at IS NULL THEN 1 ELSE 0 END), 0) AS eligible,
         COALESCE(SUM(CASE WHEN c.opt_out_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS opted_out
       FROM crm_contacts c
       WHERE ${clause}`
    )
    .bind(...params)
    .first<{ eligible: number; opted_out: number }>();

  return {
    eligible: Number(row?.eligible ?? 0),
    optedOut: Number(row?.opted_out ?? 0),
  };
}

/** Crea una campaña y encola sus destinatarios para envío por lotes seguro en Workers. */
export async function createCampaign(
  ctx: CrmContext,
  formData: FormData,
  encryptionKey: string | undefined
) {
  const str = (key: string) => {
    const v = formData.get(key);
    return typeof v === "string" ? v.trim() : "";
  };

  const name = str("name").slice(0, 120);
  const templateName = str("templateName");
  const templateLanguage = str("templateLanguage");
  const scopeRaw = str("scope");
  const scope: "saved" | "all" | "tag" =
    scopeRaw === "all" || scopeRaw === "tag" ? scopeRaw : "saved";
  const tagId = str("tagId");

  if (!name) throw new CrmError("Pon un nombre a tu campaña.");
  if (!templateName || !templateLanguage) {
    throw new CrmError("Selecciona una plantilla aprobada.");
  }

  let rawBodyParams: string[] = [];
  const paramsJson = str("bodyParams");
  if (paramsJson) {
    try {
      const parsed = JSON.parse(paramsJson);
      if (Array.isArray(parsed)) {
        rawBodyParams = parsed.map((v) => (typeof v === "string" ? v : ""));
      }
    } catch {
      throw new CrmError("Parámetros de plantilla inválidos.");
    }
  }

  // Verificar plantilla directamente con Meta para evitar envíos a plantillas no aprobadas.
  const { templates } = await fetchTemplates(ctx, encryptionKey);
  const tpl = templates.find(
    (t) => t.name === templateName && t.language === templateLanguage
  );
  if (!tpl) throw new CrmError("Plantilla no encontrada en tu cuenta de WhatsApp.", 404);
  if (tpl.status !== "APPROVED") {
    throw new CrmError(`La plantilla "${tpl.name}" aún no está aprobada (estado: ${tpl.status}).`, 409);
  }
  if (tpl.variableCount > 0) {
    for (let i = 0; i < tpl.variableCount; i++) {
      if (!(rawBodyParams[i] ?? "").trim()) {
        throw new CrmError(`Completa la variable {{${i + 1}}} de la plantilla.`);
      }
    }
  }

  const campaignId = crypto.randomUUID();
  let headerMediaKey: string | null = null;
  let headerMediaMime: string | null = null;
  let headerMediaFilename: string | null = null;

  if (tpl.headerType === "IMAGE" || tpl.headerType === "VIDEO" || tpl.headerType === "DOCUMENT") {
    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File) || fileEntry.size <= 0) {
      throw new CrmError(`Esta plantilla requiere subir un archivo de cabecera (${tpl.headerType}).`);
    }
    const validated = validateHeaderUpload(fileEntry, tpl.headerType);
    if (fileEntry.size > validated.maxBytes) {
      const mb = Math.round(validated.maxBytes / (1024 * 1024));
      throw new CrmError(`El archivo supera el límite de ${mb} MB.`);
    }
    if (!ctx.media) throw new CrmError("Almacenamiento R2 no disponible.", 500);
    const bytes = await fileEntry.arrayBuffer();
    headerMediaKey = `${ctx.accountId}/campaigns/${campaignId}`;
    headerMediaMime = validated.mime;
    headerMediaFilename = validated.filename;
    await ctx.media.put(headerMediaKey, bytes, {
      httpMetadata: { contentType: validated.mime },
      customMetadata: { accountId: ctx.accountId, campaignId },
    });
  }

  // Obtener contactos elegibles (sin opt-out)
  const { clause, params } = buildAudienceWhere(ctx.accountId, scope, tagId);
  const contactsRes = await ctx.db
    .prepare(
      `SELECT c.id, c.phone, c.name
       FROM crm_contacts c
       WHERE ${clause} AND c.opt_out_at IS NULL
       ORDER BY c.created_at DESC
       LIMIT ${MAX_CAMPAIGN_RECIPIENTS}`
    )
    .bind(...params)
    .all<{ id: string; phone: string; name: string | null }>();

  const recipients = contactsRes.results;
  if (recipients.length === 0) {
    if (headerMediaKey && ctx.media) await ctx.media.delete(headerMediaKey).catch(() => {});
    throw new CrmError("No hay contactos elegibles para este segmento.", 409);
  }

  await ctx.db
    .prepare(
      `INSERT INTO crm_campaigns (
         id, account_id, name, template_name, template_language, template_category,
         header_type, header_media_key, header_media_mime, header_media_filename,
         body_text, body_params_json, target_tag_id, target_scope,
         status, total_recipients, created_by
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)`
    )
    .bind(
      campaignId,
      ctx.accountId,
      name,
      tpl.name,
      tpl.language,
      tpl.category,
      tpl.headerType,
      headerMediaKey,
      headerMediaMime,
      headerMediaFilename,
      tpl.bodyText,
      JSON.stringify(rawBodyParams.slice(0, tpl.variableCount)),
      scope === "tag" ? tagId : null,
      scope,
      recipients.length,
      ctx.userId
    )
    .run();

  // Insertar destinatarios en lotes de 40 statements por transacción D1
  for (let i = 0; i < recipients.length; i += 40) {
    const slice = recipients.slice(i, i + 40);
    await ctx.db.batch(
      slice.map((r) =>
        ctx.db
          .prepare(
            `INSERT INTO crm_campaign_recipients
               (id, account_id, campaign_id, contact_id, phone, contact_name, status)
             VALUES (?, ?, ?, ?, ?, ?, 'pending')`
          )
          .bind(crypto.randomUUID(), ctx.accountId, campaignId, r.id, r.phone, r.name)
      )
    );
  }

  return { campaignId, totalRecipients: recipients.length };
}

/** Envía un lote de hasta 15 destinatarios pendientes de una campaña (reutilizable y reanudable). */
export async function sendCampaignBatch(
  ctx: CrmContext,
  campaignId: string,
  encryptionKey: string | undefined,
  batchSize = DEFAULT_BATCH_SIZE
) {
  const campaign = await ctx.db
    .prepare(
      `SELECT id, template_name, template_language, header_type, header_media_key,
              header_media_mime, header_media_filename, body_text, body_params_json,
              status, total_recipients, sent_count, failed_count
       FROM crm_campaigns
       WHERE account_id = ? AND id = ?`
    )
    .bind(ctx.accountId, campaignId)
    .first<{
      id: string;
      template_name: string;
      template_language: string;
      header_type: "IMAGE" | "VIDEO" | "DOCUMENT" | "TEXT" | null;
      header_media_key: string | null;
      header_media_mime: string | null;
      header_media_filename: string | null;
      body_text: string;
      body_params_json: string;
      status: string;
      total_recipients: number;
      sent_count: number;
      failed_count: number;
    }>();

  if (!campaign) throw new CrmError("Campaña no encontrada.", 404);

  const limit = Math.min(20, Math.max(1, batchSize));
  const leaseNow = new Date().toISOString();
  const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  // Reclamo atómico por lease (evita envíos duplicados ante doble clic o pestañas concurrentes)
  const pendingRes = await ctx.db
    .prepare(
      `UPDATE crm_campaign_recipients
          SET sending_started_at = ?
        WHERE id IN (
          SELECT id
            FROM crm_campaign_recipients
           WHERE account_id = ? AND campaign_id = ? AND status = 'pending'
             AND (sending_started_at IS NULL OR sending_started_at < ?)
           ORDER BY rowid ASC
           LIMIT ?
        )
        RETURNING id, contact_id, phone, contact_name`
    )
    .bind(leaseNow, ctx.accountId, campaignId, staleBefore, limit)
    .all<{ id: string; contact_id: string; phone: string; contact_name: string | null }>();

  const pending = pendingRes.results;
  if (pending.length === 0) {
    // Solo marcar completada si no quedan pendientes (ni siquiera en curso)
    const remainingAny = await ctx.db
      .prepare(
        `SELECT COUNT(*) AS cnt
           FROM crm_campaign_recipients
          WHERE account_id = ? AND campaign_id = ? AND status = 'pending'`
      )
      .bind(ctx.accountId, campaignId)
      .first<{ cnt: number }>();

    const stillPending = remainingAny?.cnt ?? 0;
    if (stillPending === 0 && campaign.status !== "completed") {
      await ctx.db
        .prepare(
          `UPDATE crm_campaigns
           SET status = 'completed', completed_at = COALESCE(completed_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
           WHERE account_id = ? AND id = ?`
        )
        .bind(ctx.accountId, campaignId)
        .run();
    }
    return {
      processed: 0,
      remaining: stillPending,
      sentCount: campaign.sent_count,
      failedCount: campaign.failed_count,
      status: stillPending === 0 ? ("completed" as const) : ("running" as const),
    };
  }

  const config = await findConfig(ctx.db, ctx.accountId);
  if (!config) throw new CrmError("WhatsApp aún no está configurado.", 409);
  const token = await decryptSecret(config.access_token, encryptionKey);

  // Subir la imagen/archivo de cabecera a Meta UNA sola vez por lote.
  let metaMediaId: string | undefined;
  let mediaSize: number | null = null;
  if (campaign.header_media_key && campaign.header_type && campaign.header_type !== "TEXT") {
    if (!ctx.media) throw new CrmError("Almacenamiento R2 no disponible.", 500);
    const obj = await ctx.media.get(campaign.header_media_key);
    if (!obj) throw new CrmError("El archivo de cabecera de esta campaña ya no existe en R2.", 409);
    const bytes = await obj.arrayBuffer();
    mediaSize = bytes.byteLength;
    metaMediaId = await uploadMediaToMeta(
      config.phone_number_id,
      token,
      bytes,
      campaign.header_media_mime || "image/jpeg",
      campaign.header_media_filename || "promo.jpg"
    );
  }

  const rawParams = JSON.parse(campaign.body_params_json || "[]") as string[];
  const msgContentType =
    campaign.header_type === "IMAGE"
      ? "image"
      : campaign.header_type === "VIDEO"
        ? "video"
        : campaign.header_type === "DOCUMENT"
          ? "document"
          : "text";

  let batchSent = 0;
  let batchFailed = 0;

  for (const r of pending) {
    const resolvedParams = rawParams.map((p) => sanitizeTemplateParam(p, r.contact_name));
    const renderedText = renderTemplateBody(campaign.body_text, resolvedParams);
    const now = new Date().toISOString();

    try {
      const waId = await sendTemplateMessage(config.phone_number_id, token, r.phone, {
        name: campaign.template_name,
        language: campaign.template_language,
        headerType: campaign.header_type,
        headerMediaId: metaMediaId,
        headerFilename: campaign.header_media_filename ?? undefined,
        bodyParams: resolvedParams,
      });

      // Asegurar conversación y registrar el mensaje en la Bandeja del cliente.
      await ctx.db
        .prepare(
          `INSERT INTO crm_conversations (id, account_id, contact_id)
           VALUES (?, ?, ?)
           ON CONFLICT (account_id, contact_id) DO NOTHING`
        )
        .bind(crypto.randomUUID(), ctx.accountId, r.contact_id)
        .run();

      const conv = await ctx.db
        .prepare("SELECT id FROM crm_conversations WHERE account_id = ? AND contact_id = ?")
        .bind(ctx.accountId, r.contact_id)
        .first<{ id: string }>();

      const messageId = crypto.randomUUID();
      if (conv) {
        await ctx.db.batch([
          ctx.db
            .prepare(
              `INSERT INTO crm_messages (
                 id, account_id, conversation_id, sender_type, sender_id,
                 content_type, content_text, media_id, media_key, media_mime,
                 media_filename, media_size, wa_message_id, status, created_at
               ) VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?)`
            )
            .bind(
              messageId,
              ctx.accountId,
              conv.id,
              ctx.userId,
              msgContentType,
              renderedText,
              metaMediaId ?? null,
              campaign.header_media_key,
              campaign.header_media_mime,
              campaign.header_media_filename,
              mediaSize,
              waId,
              now
            ),
          ctx.db
            .prepare(
              `UPDATE crm_conversations
               SET last_message_text = ?, last_message_at = ?
               WHERE account_id = ? AND id = ?`
            )
            .bind(renderedText.slice(0, 200), now, ctx.accountId, conv.id),
          ctx.db
            .prepare(
              `UPDATE crm_campaign_recipients
               SET status = 'sent', message_id = ?, wa_message_id = ?, sent_at = ?, error_text = NULL
               WHERE account_id = ? AND id = ?`
            )
            .bind(messageId, waId, now, ctx.accountId, r.id),
        ]);
      }
      batchSent += 1;
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Error de envío.";
      await ctx.db
        .prepare(
          `UPDATE crm_campaign_recipients
           SET status = 'failed', error_text = ?, sent_at = ?
           WHERE account_id = ? AND id = ?`
        )
        .bind(reason.slice(0, 300), now, ctx.accountId, r.id)
        .run();
      batchFailed += 1;
    }
  }

  const remainingRow = await ctx.db
    .prepare(
      `SELECT COUNT(*) AS remaining
       FROM crm_campaign_recipients
       WHERE account_id = ? AND campaign_id = ? AND status = 'pending'`
    )
    .bind(ctx.accountId, campaignId)
    .first<{ remaining: number }>();

  const remaining = Number(remainingRow?.remaining ?? 0);
  const nextStatus = remaining === 0 ? "completed" : "running";
  const sentCount = campaign.sent_count + batchSent;
  const failedCount = campaign.failed_count + batchFailed;

  await ctx.db
    .prepare(
      `UPDATE crm_campaigns
       SET sent_count = ?, failed_count = ?, status = ?,
           completed_at = CASE WHEN ? = 'completed' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE completed_at END
       WHERE account_id = ? AND id = ?`
    )
    .bind(sentCount, failedCount, nextStatus, nextStatus, ctx.accountId, campaignId)
    .run();

  return {
    processed: pending.length,
    remaining,
    sentCount,
    failedCount,
    status: nextStatus,
  };
}

/** Lista campañas con métricas reales actualizadas desde crm_messages (delivered / read / failed). */
export async function listCampaigns(ctx: CrmContext) {
  const res = await ctx.db
    .prepare(
      `SELECT
         cp.id, cp.name, cp.template_name, cp.template_language, cp.template_category,
         cp.header_type, cp.target_scope, t.name AS target_tag_name, cp.status,
         cp.total_recipients, cp.created_at, cp.completed_at,
         COALESCE(SUM(CASE WHEN r.status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
         COALESCE(SUM(CASE WHEN r.status = 'sent' THEN 1 ELSE 0 END), 0) AS sent_count,
         COALESCE(SUM(CASE WHEN m.status IN ('delivered','read') THEN 1 ELSE 0 END), 0) AS delivered_count,
         COALESCE(SUM(CASE WHEN m.status = 'read' THEN 1 ELSE 0 END), 0) AS read_count,
         COALESCE(SUM(CASE WHEN r.status = 'failed' OR m.status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_count
       FROM crm_campaigns cp
       LEFT JOIN crm_tags t ON t.id = cp.target_tag_id AND t.account_id = cp.account_id
       LEFT JOIN crm_campaign_recipients r ON r.campaign_id = cp.id AND r.account_id = cp.account_id
       LEFT JOIN crm_messages m ON m.id = r.message_id AND m.account_id = cp.account_id
       WHERE cp.account_id = ?
       GROUP BY cp.id
       ORDER BY cp.created_at DESC
       LIMIT 50`
    )
    .bind(ctx.accountId)
    .all<CrmCampaignSummary>();

  return { campaigns: res.results };
}

export async function getCampaignDetail(ctx: CrmContext, campaignId: string) {
  const campaign = await ctx.db
    .prepare("SELECT id, name, template_name, body_text, status FROM crm_campaigns WHERE account_id = ? AND id = ?")
    .bind(ctx.accountId, campaignId)
    .first<{ id: string; name: string; template_name: string; body_text: string; status: string }>();
  if (!campaign) throw new CrmError("Campaña no encontrada.", 404);

  const recipients = await ctx.db
    .prepare(
      `SELECT r.id, r.contact_id, r.phone, r.contact_name, r.status,
              m.status AS delivery_status,
              COALESCE(m.error_text, r.error_text) AS error_text,
              r.sent_at
       FROM crm_campaign_recipients r
       LEFT JOIN crm_messages m ON m.id = r.message_id AND m.account_id = r.account_id
       WHERE r.account_id = ? AND r.campaign_id = ?
       ORDER BY r.rowid ASC
       LIMIT 500`
    )
    .bind(ctx.accountId, campaignId)
    .all<CrmCampaignRecipientRow>();

  return { campaign, recipients: recipients.results };
}

/** Envía una plantilla aprobada 1 a 1 desde la Bandeja (funciona incluso fuera de la ventana de 24 h). */
export async function sendConversationTemplate(
  ctx: CrmContext,
  conversationId: string,
  formData: FormData,
  encryptionKey: string | undefined
) {
  const str = (key: string) => {
    const v = formData.get(key);
    return typeof v === "string" ? v.trim() : "";
  };

  const templateName = str("templateName");
  const templateLanguage = str("templateLanguage");
  if (!templateName || !templateLanguage) {
    throw new CrmError("Selecciona una plantilla aprobada.");
  }

  let rawBodyParams: string[] = [];
  const paramsJson = str("bodyParams");
  if (paramsJson) {
    try {
      const parsed = JSON.parse(paramsJson);
      if (Array.isArray(parsed)) rawBodyParams = parsed.map((v) => (typeof v === "string" ? v : ""));
    } catch {
      throw new CrmError("Parámetros inválidos.");
    }
  }

  const conv = await ctx.db
    .prepare(
      `SELECT v.id, c.phone, c.name
       FROM crm_conversations v
       JOIN crm_contacts c ON c.account_id = v.account_id AND c.id = v.contact_id
       WHERE v.account_id = ? AND v.id = ?`
    )
    .bind(ctx.accountId, conversationId)
    .first<{ id: string; phone: string; name: string | null }>();
  if (!conv) throw new CrmError("Conversación no encontrada.", 404);

  const { templates } = await fetchTemplates(ctx, encryptionKey);
  const tpl = templates.find(
    (t) => t.name === templateName && t.language === templateLanguage
  );
  if (!tpl) throw new CrmError("Plantilla no encontrada.", 404);
  if (tpl.status !== "APPROVED") {
    throw new CrmError(`La plantilla "${tpl.name}" no está aprobada (${tpl.status}).`, 409);
  }
  for (let i = 0; i < tpl.variableCount; i++) {
    if (!(rawBodyParams[i] ?? "").trim()) {
      throw new CrmError(`Completa la variable {{${i + 1}}}.`);
    }
  }

  const config = await findConfig(ctx.db, ctx.accountId);
  if (!config) throw new CrmError("WhatsApp aún no está configurado.", 409);
  const token = await decryptSecret(config.access_token, encryptionKey);

  const messageId = crypto.randomUUID();
  const now = new Date().toISOString();
  const resolvedParams = rawBodyParams
    .slice(0, tpl.variableCount)
    .map((p) => sanitizeTemplateParam(p, conv.name));
  const renderedText = renderTemplateBody(tpl.bodyText, resolvedParams);

  let mediaKey: string | null = null;
  let mediaMime: string | null = null;
  let mediaFilename: string | null = null;
  let mediaSize: number | null = null;
  let metaMediaId: string | undefined;

  if (tpl.headerType === "IMAGE" || tpl.headerType === "VIDEO" || tpl.headerType === "DOCUMENT") {
    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File) || fileEntry.size <= 0) {
      throw new CrmError(`Sube el archivo de cabecera (${tpl.headerType}) para esta plantilla.`);
    }
    const validated = validateHeaderUpload(fileEntry, tpl.headerType);
    if (fileEntry.size > validated.maxBytes) {
      const mb = Math.round(validated.maxBytes / (1024 * 1024));
      throw new CrmError(`El archivo supera el límite de ${mb} MB.`);
    }
    const bytes = await fileEntry.arrayBuffer();
    mediaMime = validated.mime;
    mediaFilename = validated.filename;
    mediaSize = bytes.byteLength;
    if (ctx.media) {
      mediaKey = mediaObjectKey(ctx.accountId, conversationId, messageId);
      await ctx.media.put(mediaKey, bytes, {
        httpMetadata: { contentType: validated.mime },
        customMetadata: { accountId: ctx.accountId, conversationId, messageId },
      });
    }
    metaMediaId = await uploadMediaToMeta(
      config.phone_number_id,
      token,
      bytes,
      validated.mime,
      validated.filename
    );
  }

  const msgContentType =
    tpl.headerType === "IMAGE"
      ? "image"
      : tpl.headerType === "VIDEO"
        ? "video"
        : tpl.headerType === "DOCUMENT"
          ? "document"
          : "text";

  await ctx.db
    .prepare(
      `INSERT INTO crm_messages (
         id, account_id, conversation_id, sender_type, sender_id,
         content_type, content_text, media_id, media_key, media_mime,
         media_filename, media_size, status, created_at
       ) VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?, ?, ?, ?, 'sending', ?)`
    )
    .bind(
      messageId,
      ctx.accountId,
      conversationId,
      ctx.userId,
      msgContentType,
      renderedText,
      metaMediaId ?? null,
      mediaKey,
      mediaMime,
      mediaFilename,
      mediaSize,
      now
    )
    .run();

  let waId: string;
  try {
    waId = await sendTemplateMessage(config.phone_number_id, token, conv.phone, {
      name: tpl.name,
      language: tpl.language,
      headerType: tpl.headerType,
      headerMediaId: metaMediaId,
      headerFilename: mediaFilename ?? undefined,
      bodyParams: resolvedParams,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "No se pudo enviar la plantilla.";
    await ctx.db
      .prepare(
        "UPDATE crm_messages SET status = 'failed', error_text = ? WHERE account_id = ? AND id = ?"
      )
      .bind(reason, ctx.accountId, messageId)
      .run();
    throw new CrmError(reason, 502);
  }

  await ctx.db.batch([
    ctx.db
      .prepare(
        "UPDATE crm_messages SET status = 'sent', wa_message_id = ? WHERE account_id = ? AND id = ?"
      )
      .bind(waId, ctx.accountId, messageId),
    ctx.db
      .prepare(
        `UPDATE crm_conversations SET last_message_text = ?, last_message_at = ?
         WHERE account_id = ? AND id = ?`
      )
      .bind(renderedText.slice(0, 200), now, ctx.accountId, conversationId),
  ]);

  return { id: messageId };
}
