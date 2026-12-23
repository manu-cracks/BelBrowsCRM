// Ruta pública (sin sesión): se autentica con el token de verificación y la firma de Meta.
import { getAppCloudflareContext, getAppEnv } from "@/lib/cloudflare";
import { decryptSecret, verifyMetaSignature } from "@/lib/crm/crypto";
import { mirrorPendingBatch } from "@/lib/crm/media";
import { processWebhook, type WebhookPayload } from "@/lib/crm/webhook";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const challenge = params.get("hub.challenge");
  const token = params.get("hub.verify_token");
  if (params.get("hub.mode") !== "subscribe" || !challenge || !token) {
    return new Response("Solicitud inválida", { status: 400 });
  }
  const env = await getAppEnv();
  const { results } = await env.DB.prepare(
    "SELECT verify_token FROM crm_whatsapp_config"
  ).all<{ verify_token: string }>();
  for (const row of results) {
    const stored = await decryptSecret(row.verify_token, env.ENCRYPTION_KEY).catch(() => null);
    if (stored === token) {
      return new Response(challenge, { headers: { "Content-Type": "text/plain" } });
    }
  }
  return new Response("Token incorrecto", { status: 403 });
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 1_000_000) {
    return new Response("Demasiado grande", { status: 413 });
  }
  const { env, ctx } = await getAppCloudflareContext();
  const raw = await request.text();
  const valid = await verifyMetaSignature(
    raw,
    request.headers.get("x-hub-signature-256"),
    env.META_APP_SECRET
  );
  if (!valid) return new Response("Firma inválida", { status: 401 });

  let payload: WebhookPayload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }
  try {
    // Se guarda el mensaje antes de responder: si falla, Meta reintenta.
    const pendingMedia = await processWebhook(env.DB, payload);
    // Descarga y copia en Cloudflare R2 en segundo plano sin retrasar el 200 OK a Meta.
    if (pendingMedia.length > 0) {
      ctx.waitUntil(mirrorPendingBatch(env, pendingMedia));
    }
  } catch (err) {
    console.error("[crm webhook]", err);
    return new Response("Error", { status: 500 });
  }
  return new Response("OK");
}
