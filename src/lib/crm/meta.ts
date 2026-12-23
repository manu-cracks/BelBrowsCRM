// Cliente de la API de WhatsApp Cloud. Basado en wacrm (MIT, © 2026 Arnas Donauskas).
const BASE = "https://graph.facebook.com/v22.0";

export class MetaError extends Error {}

const MAX_RETRIES = 2;

async function call<T>(path: string, token: string, body?: unknown, method?: string): Promise<T> {
  const httpMethod = method ?? (body ? "POST" : "GET");
  const canRetry = httpMethod === "GET";

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${BASE}/${path}`, {
        method: httpMethod,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      if (canRetry && attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
        continue;
      }
      throw new MetaError(
        `Meta: error de red o timeout (${err instanceof Error ? err.message : "desconocido"})`
      );
    }

    if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES && canRetry) {
      await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
      continue;
    }

    const data = (await res.json().catch(() => ({}))) as T & {
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      const code = data.error?.code ? ` (código ${data.error.code})` : "";
      throw new MetaError(`Meta: ${data.error?.message ?? `HTTP ${res.status}`}${code}`);
    }
    return data;
  }

  throw new MetaError("Meta: reintentos agotados.");
}

export const getPhoneNumber = (phoneNumberId: string, token: string) =>
  call<{ display_phone_number?: string; verified_name?: string }>(
    `${phoneNumberId}?fields=display_phone_number,verified_name`,
    token
  );

export const listWabaNumbers = (wabaId: string, token: string) =>
  call<{ data: { id: string }[] }>(`${wabaId}/phone_numbers?fields=id&limit=100`, token);

export const subscribeWaba = (wabaId: string, token: string) =>
  call(`${wabaId}/subscribed_apps`, token, undefined, "POST");

export const registerNumber = (phoneNumberId: string, token: string, pin: string) =>
  call(`${phoneNumberId}/register`, token, { messaging_product: "whatsapp", pin });

export async function sendText(phoneNumberId: string, token: string, to: string, body: string) {
  const data = await call<{ messages: { id: string }[] }>(`${phoneNumberId}/messages`, token, {
    messaging_product: "whatsapp",
    to,
    type: "text",
    text: { body },
  });
  return data.messages[0].id;
}

export async function uploadMediaToMeta(
  phoneNumberId: string,
  token: string,
  bytes: ArrayBuffer,
  mime: string,
  filename: string
): Promise<string> {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", mime);
  form.append("file", new Blob([bytes], { type: mime }), filename);

  const res = await fetch(`${BASE}/${phoneNumberId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string; code?: number };
  };
  if (!res.ok || !data.id) {
    const code = data.error?.code ? ` (código ${data.error.code})` : "";
    throw new MetaError(`Meta media upload: ${data.error?.message ?? `HTTP ${res.status}`}${code}`);
  }
  return data.id;
}

export type OutboundMediaType = "image" | "audio" | "video" | "document";

export async function sendMediaMessage(
  phoneNumberId: string,
  token: string,
  to: string,
  opts: {
    type: OutboundMediaType;
    mediaId: string;
    caption?: string;
    filename?: string;
    voice?: boolean;
  }
): Promise<string> {
  const payload: Record<string, unknown> = {
    messaging_product: "whatsapp",
    to,
    type: opts.type,
  };
  if (opts.type === "image") {
    payload.image = { id: opts.mediaId, ...(opts.caption ? { caption: opts.caption } : {}) };
  } else if (opts.type === "video") {
    payload.video = { id: opts.mediaId, ...(opts.caption ? { caption: opts.caption } : {}) };
  } else if (opts.type === "audio") {
    payload.audio = { id: opts.mediaId, ...(opts.voice ? { voice: true } : {}) };
  } else {
    payload.document = {
      id: opts.mediaId,
      ...(opts.filename ? { filename: opts.filename } : {}),
      ...(opts.caption ? { caption: opts.caption } : {}),
    };
  }
  const data = await call<{ messages: { id: string }[] }>(`${phoneNumberId}/messages`, token, payload);
  return data.messages[0].id;
}

export async function sendTypingIndicator(
  phoneNumberId: string,
  token: string,
  inboundWaMessageId: string
): Promise<void> {
  await call(`${phoneNumberId}/messages`, token, {
    messaging_product: "whatsapp",
    status: "read",
    message_id: inboundWaMessageId,
    typing_indicator: { type: "text" },
  });
}

export interface MetaTemplateComponent {
  type: "HEADER" | "BODY" | "FOOTER" | "BUTTONS" | string;
  format?: "IMAGE" | "VIDEO" | "DOCUMENT" | "TEXT" | string;
  text?: string;
  buttons?: { type: string; text: string; url?: string }[];
}

export interface MetaTemplateRaw {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  components?: MetaTemplateComponent[];
}

export const listMessageTemplates = (wabaId: string, token: string) =>
  call<{ data: MetaTemplateRaw[] }>(
    `${wabaId}/message_templates?fields=id,name,status,category,language,components&limit=100`,
    token
  );

export async function sendTemplateMessage(
  phoneNumberId: string,
  token: string,
  to: string,
  opts: {
    name: string;
    language: string;
    headerType?: "IMAGE" | "VIDEO" | "DOCUMENT" | "TEXT" | null;
    headerMediaId?: string;
    headerFilename?: string;
    bodyParams?: string[];
  }
): Promise<string> {
  const components: Record<string, unknown>[] = [];

  if (opts.headerMediaId && opts.headerType) {
    if (opts.headerType === "IMAGE") {
      components.push({
        type: "header",
        parameters: [{ type: "image", image: { id: opts.headerMediaId } }],
      });
    } else if (opts.headerType === "VIDEO") {
      components.push({
        type: "header",
        parameters: [{ type: "video", video: { id: opts.headerMediaId } }],
      });
    } else if (opts.headerType === "DOCUMENT") {
      components.push({
        type: "header",
        parameters: [
          {
            type: "document",
            document: {
              id: opts.headerMediaId,
              ...(opts.headerFilename ? { filename: opts.headerFilename } : {}),
            },
          },
        ],
      });
    }
  }

  if (opts.bodyParams && opts.bodyParams.length > 0) {
    components.push({
      type: "body",
      parameters: opts.bodyParams.map((text) => ({ type: "text", text })),
    });
  }

  const data = await call<{ messages: { id: string }[] }>(`${phoneNumberId}/messages`, token, {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: opts.name,
      language: { code: opts.language },
      ...(components.length > 0 ? { components } : {}),
    },
  });
  return data.messages[0].id;
}

export const getMediaInfo = (mediaId: string, token: string) =>
  call<{ url: string; mime_type?: string; file_size?: number }>(
    encodeURIComponent(mediaId),
    token
  );

export async function downloadMediaBinary(
  url: string,
  token: string,
  maxBytes = 25 * 1024 * 1024
): Promise<{ bytes: ArrayBuffer; contentType: string | null }> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    throw new MetaError(`Meta media: HTTP ${res.status}`);
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > maxBytes) {
    throw new MetaError("El archivo supera el límite permitido (25 MB).");
  }
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > maxBytes) {
    throw new MetaError("El archivo supera el límite permitido (25 MB).");
  }
  return { bytes, contentType: res.headers.get("content-type") };
}
