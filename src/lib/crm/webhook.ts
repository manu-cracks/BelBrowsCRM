// Procesa eventos de Meta. Basado en wacrm (MIT, © 2026 Arnas Donauskas).
import type { PendingMedia } from "./media";

interface Media {
  id: string;
  mime_type?: string;
  caption?: string;
  filename?: string;
}

interface InboundMessage {
  id: string;
  from?: string;
  timestamp: string;
  type: string;
  text?: { body: string };
  image?: Media;
  video?: Media;
  audio?: Media;
  document?: Media;
  sticker?: Media;
  button?: { text?: string };
  interactive?: { button_reply?: { title: string }; list_reply?: { title: string } };
  location?: { latitude: number; longitude: number; name?: string };
}

interface ChangeValue {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: InboundMessage[];
  statuses?: { id: string; status: string; errors?: { code: number; title: string }[] }[];
}

export interface WebhookPayload {
  entry?: { changes?: { value?: ChangeValue }[] }[];
}

const LABELS: Record<string, string> = {
  image: "📷 Imagen",
  video: "🎬 Video",
  audio: "🎤 Audio",
  document: "📄 Documento",
  sticker: "Sticker",
};

function parseContent(m: InboundMessage) {
  const media = m.image ?? m.video ?? m.audio ?? m.document ?? m.sticker;
  const text =
    m.text?.body ??
    media?.caption ??
    media?.filename ??
    m.button?.text ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    (m.location
      ? `📍 ${m.location.name ?? ""} ${m.location.latitude}, ${m.location.longitude}`
      : undefined) ??
    LABELS[m.type] ??
    "Mensaje no compatible";
  return {
    text,
    mediaId: media?.id ?? null,
    mediaMime: media?.mime_type?.slice(0, 120) ?? null,
    mediaFilename: media?.filename?.slice(0, 200) ?? null,
  };
}

async function storeInbound(
  db: D1Database,
  accountId: string,
  m: InboundMessage,
  name?: string
): Promise<PendingMedia | null> {
  // Los remitentes sin teléfono (solo nombre de usuario) aún no se admiten.
  const phone = (m.from ?? "").replace(/\D/g, "");
  if (!/^[1-9]\d{7,14}$/.test(phone)) {
    console.warn("[crm webhook] mensaje sin teléfono utilizable:", m.id);
    return null;
  }
  await db
    .prepare(
      `INSERT INTO crm_contacts (id, account_id, phone, name) VALUES (?, ?, ?, ?)
       ON CONFLICT (account_id, phone) DO UPDATE SET
         name = COALESCE(NULLIF(trim(crm_contacts.name), ''), excluded.name),
         updated_at = CASE
           WHEN NULLIF(trim(crm_contacts.name), '') IS NULL AND excluded.name IS NOT NULL
           THEN strftime('%Y-%m-%dT%H:%M:%fZ','now')
           ELSE crm_contacts.updated_at
         END`
    )
    .bind(crypto.randomUUID(), accountId, phone, name?.trim().slice(0, 120) || null)
    .run();
  await db
    .prepare(
      `INSERT INTO crm_conversations (id, account_id, contact_id)
       SELECT ?, account_id, id FROM crm_contacts WHERE account_id = ? AND phone = ?
       ON CONFLICT (account_id, contact_id) DO NOTHING`
    )
    .bind(crypto.randomUUID(), accountId, phone)
    .run();
  const conversation = await db
    .prepare(
      `SELECT v.id FROM crm_conversations v
       JOIN crm_contacts c ON c.account_id = v.account_id AND c.id = v.contact_id
       WHERE v.account_id = ? AND c.phone = ?`
    )
    .bind(accountId, phone)
    .first<{ id: string }>();
  if (!conversation) throw new Error("No se pudo abrir la conversación.");

  const seconds = Number(m.timestamp);
  const at = new Date(Number.isFinite(seconds) ? seconds * 1000 : Date.now()).toISOString();
  const { text, mediaId, mediaMime, mediaFilename } = parseContent(m);
  const messageId = crypto.randomUUID();

  // Transacción: un reintento de Meta no duplica el mensaje ni el contador.
  const [, insertRes] = await db.batch([
    db
      .prepare(
        `UPDATE crm_conversations SET
           unread_count = unread_count + 1,
           status = 'open',
           last_inbound_at = max(coalesce(last_inbound_at, ''), ?1),
           last_message_text = CASE WHEN ?1 >= coalesce(last_message_at, '') THEN ?2 ELSE last_message_text END,
           last_message_at = max(coalesce(last_message_at, ''), ?1)
         WHERE account_id = ?3 AND id = ?4
           AND NOT EXISTS (SELECT 1 FROM crm_messages WHERE account_id = ?3 AND wa_message_id = ?5)`
      )
      .bind(at, text.slice(0, 200), accountId, conversation.id, m.id),
    db
      .prepare(
        `INSERT INTO crm_messages (id, account_id, conversation_id, sender_type, content_type,
           content_text, media_id, media_mime, media_filename, wa_message_id, status, created_at)
         VALUES (?, ?, ?, 'customer', ?, ?, ?, ?, ?, ?, 'received', ?)
         ON CONFLICT (account_id, wa_message_id) DO NOTHING`
      )
      .bind(
        messageId,
        accountId,
        conversation.id,
        m.type,
        text,
        mediaId,
        mediaMime,
        mediaFilename,
        m.id,
        at
      ),
  ]);

const OPT_OUT_PATTERN =
  /^(salir|stop|baja|cancelar|no recibir promos|no recibir promociones|no recibir mas|no recibir más)$/i;

  if (OPT_OUT_PATTERN.test(text.trim())) {
    await db
      .prepare("UPDATE crm_contacts SET opt_out_at = ? WHERE account_id = ? AND phone = ?")
      .bind(at, accountId, phone)
      .run();
  }

  if (mediaId && (insertRes.meta?.changes ?? 0) > 0) {
    return {
      accountId,
      conversationId: conversation.id,
      messageId,
      mediaId,
      mediaMime,
      mediaFilename,
    };
  }
  return null;
}

/** Los estados llegan desordenados: solo se avanza, nunca se retrocede. */
const PREVIOUS: Record<string, string> = {
  sent: "'sending'",
  delivered: "'sending','sent'",
  read: "'sending','sent','delivered'",
  failed: "'sending','sent'",
};

export async function processWebhook(
  db: D1Database,
  payload: WebhookPayload
): Promise<PendingMedia[]> {
  const pendingMedia: PendingMedia[] = [];
  for (const entry of payload.entry ?? []) {
    for (const { value } of entry.changes ?? []) {
      const phoneNumberId = value?.metadata?.phone_number_id;
      if (!value || !phoneNumberId) continue;
      const config = await db
        .prepare("SELECT account_id FROM crm_whatsapp_config WHERE phone_number_id = ?")
        .bind(phoneNumberId)
        .first<{ account_id: string }>();
      if (!config) continue;

      for (const m of value.messages ?? []) {
        if (m.type === "reaction") continue;
        const contact = value.contacts?.find((c) => c.wa_id === m.from) ?? value.contacts?.[0];
        const pending = await storeInbound(db, config.account_id, m, contact?.profile?.name);
        if (pending) pendingMedia.push(pending);
      }

      for (const s of value.statuses ?? []) {
        if (!Object.hasOwn(PREVIOUS, s.status)) continue;
        const error = s.errors?.[0] ? `${s.errors[0].title} (código ${s.errors[0].code})` : null;
        await db
          .prepare(
            `UPDATE crm_messages SET status = ?, error_text = ?
             WHERE account_id = ? AND wa_message_id = ? AND status IN (${PREVIOUS[s.status]})`
          )
          .bind(s.status, error, config.account_id, s.id)
          .run();
      }
    }
  }
  return pendingMedia;
}
