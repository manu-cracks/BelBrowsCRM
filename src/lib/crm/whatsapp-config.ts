import { CrmError, type CrmContext } from "./context";
import { decryptSecret, encryptSecret } from "./crypto";
import { getPhoneNumber, listWabaNumbers, MetaError, registerNumber, subscribeWaba } from "./meta";

interface ConfigRow {
  phone_number_id: string;
  waba_id: string;
  access_token: string;
  verify_token: string;
  display_phone_number: string | null;
  verified_name: string | null;
  registered_at: string | null;
}

export function findConfig(db: D1Database, accountId: string) {
  return db
    .prepare("SELECT * FROM crm_whatsapp_config WHERE account_id = ?")
    .bind(accountId)
    .first<ConfigRow>();
}

/** Nunca devuelve los tokens al navegador. */
export async function getConfigSummary(ctx: CrmContext) {
  const row = await findConfig(ctx.db, ctx.accountId);
  if (!row) return { config: null };
  const { access_token: _a, verify_token: _v, ...config } = row;
  return { config };
}

export async function saveConfig(
  ctx: CrmContext,
  body: Record<string, unknown>,
  encryptionKey: string | undefined
) {
  const value = (key: string) => (typeof body[key] === "string" ? (body[key] as string).trim() : "");
  const phoneNumberId = value("phone_number_id");
  const wabaId = value("waba_id");
  const pin = value("pin");
  if (!/^\d{5,30}$/.test(phoneNumberId) || !/^\d{5,30}$/.test(wabaId)) {
    throw new CrmError("El ID del número y el WABA ID son solo dígitos.");
  }
  if (pin && !/^\d{6}$/.test(pin)) throw new CrmError("El PIN tiene 6 dígitos.");
  if (!encryptionKey) throw new CrmError("Falta configurar ENCRYPTION_KEY en el servidor.", 500);

  // Los campos de token vacíos conservan el valor guardado.
  const current = await findConfig(ctx.db, ctx.accountId);
  const token =
    value("access_token") ||
    (current ? await decryptSecret(current.access_token, encryptionKey) : "");
  const verify =
    value("verify_token") ||
    (current ? await decryptSecret(current.verify_token, encryptionKey) : "");
  if (!token || !verify) throw new CrmError("Pega el token de acceso y el token de verificación.");

  let info: Awaited<ReturnType<typeof getPhoneNumber>>;
  let registeredAt = current?.phone_number_id === phoneNumberId ? current.registered_at : null;
  try {
    info = await getPhoneNumber(phoneNumberId, token);
    const numbers = await listWabaNumbers(wabaId, token);
    if (!numbers.data.some((n) => n.id === phoneNumberId)) {
      throw new CrmError("Ese número no pertenece al WABA ID indicado.");
    }
    await subscribeWaba(wabaId, token);
    if (pin) {
      await registerNumber(phoneNumberId, token, pin);
      registeredAt = new Date().toISOString();
    }
  } catch (err) {
    if (err instanceof MetaError) throw new CrmError(err.message, 400);
    throw err;
  }

  await ctx.db
    .prepare(
      `INSERT INTO crm_whatsapp_config (account_id, phone_number_id, waba_id, access_token,
         verify_token, display_phone_number, verified_name, registered_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET
         phone_number_id = excluded.phone_number_id, waba_id = excluded.waba_id,
         access_token = excluded.access_token, verify_token = excluded.verify_token,
         display_phone_number = excluded.display_phone_number,
         verified_name = excluded.verified_name, registered_at = excluded.registered_at,
         updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`
    )
    .bind(
      ctx.accountId,
      phoneNumberId,
      wabaId,
      await encryptSecret(token, encryptionKey),
      await encryptSecret(verify, encryptionKey),
      info.display_phone_number ?? null,
      info.verified_name ?? null,
      registeredAt,
      ctx.userId
    )
    .run();
  return getConfigSummary(ctx);
}
