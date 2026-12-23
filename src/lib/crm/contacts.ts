import { CrmError, type CrmContext } from "./context";

export interface CrmTag {
  id: string;
  name: string;
  color: string;
}

export interface CrmContact {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  company: string | null;
  created_at: string;
  tags: CrmTag[];
}

export interface CrmNote {
  id: string;
  note_text: string;
  created_at: string;
  author: string | null;
}

const PAGE_SIZE = 50;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  return value.trim().slice(0, max) || null;
}

/** Solo dígitos, con código de país (formato que exige Meta). */
export function normalizePhone(raw: unknown): string {
  const digits = typeof raw === "string" ? raw.replace(/\D/g, "") : "";
  const phone = digits.length === 9 && digits.startsWith("9") ? `51${digits}` : digits;
  if (!/^[1-9]\d{7,14}$/.test(phone)) {
    throw new CrmError("Teléfono inválido. Usa 9 dígitos (Perú) o incluye el código de país.");
  }
  return phone;
}

function rethrowDuplicate(err: unknown, message: string): never {
  if (err instanceof Error && err.message.includes("UNIQUE")) throw new CrmError(message, 409);
  throw err;
}

async function assertContact(ctx: CrmContext, contactId: string) {
  const row = await ctx.db
    .prepare("SELECT id FROM crm_contacts WHERE account_id = ? AND id = ? AND deleted_at IS NULL")
    .bind(ctx.accountId, contactId)
    .first();
  if (!row) throw new CrmError("Contacto no encontrado.", 404);
}

function buildFtsQuery(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.replaceAll(/[^\p{L}\p{N}]/gu, ""))
    .filter((t) => t.length >= 2)
    .slice(0, 6);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(" AND ");
}

export async function listContacts(
  ctx: CrmContext,
  opts: { search: string; tagId: string; page: number }
) {
  const where = ["c.account_id = ?", "c.deleted_at IS NULL"];
  const params: unknown[] = [ctx.accountId];
  const search = opts.search.trim().slice(0, 40);
  if (search) {
    const ftsQuery = buildFtsQuery(search);
    if (ftsQuery) {
      where.push(
        "c.id IN (SELECT contact_id FROM crm_contacts_fts WHERE account_id = ? AND crm_contacts_fts MATCH ?)"
      );
      params.push(ctx.accountId, ftsQuery);
    } else {
      where.push(
        "(instr(lower(coalesce(c.name,'')), lower(?)) > 0 OR instr(c.phone, ?) > 0 OR instr(lower(coalesce(c.email,'')), lower(?)) > 0)"
      );
      params.push(search, search, search);
    }
  }
  if (opts.tagId) {
    where.push(
      "EXISTS (SELECT 1 FROM crm_contact_tags f WHERE f.account_id = c.account_id AND f.contact_id = c.id AND f.tag_id = ?)"
    );
    params.push(opts.tagId);
  }
  const clause = where.join(" AND ");
  const offset = (Math.max(1, Math.floor(opts.page) || 1) - 1) * PAGE_SIZE;

  const [countRes, rowsRes] = await ctx.db.batch([
    ctx.db.prepare(`SELECT COUNT(*) AS total FROM crm_contacts c WHERE ${clause}`).bind(...params),
    ctx.db
      .prepare(
        `SELECT c.id, c.phone, c.name, c.email, c.company, c.created_at,
           (SELECT json_group_array(json_object('id', t.id, 'name', t.name, 'color', t.color))
              FROM crm_contact_tags ct
              JOIN crm_tags t ON t.id = ct.tag_id AND t.account_id = ct.account_id
             WHERE ct.account_id = c.account_id AND ct.contact_id = c.id) AS tags
         FROM crm_contacts c WHERE ${clause}
         ORDER BY c.created_at DESC, c.id LIMIT ${PAGE_SIZE} OFFSET ?`
      )
      .bind(...params, offset),
  ]);

  const rows = rowsRes.results as unknown as (Omit<CrmContact, "tags"> & { tags: string })[];
  const contacts = rows.map((row) => ({ ...row, tags: JSON.parse(row.tags || "[]") as CrmTag[] }));
  const total = (countRes.results[0] as { total: number }).total;
  return { contacts, total, pageSize: PAGE_SIZE };
}

/** Crea (sin id) o actualiza un contacto y reemplaza sus etiquetas en una sola transacción. */
export async function saveContact(ctx: CrmContext, body: Record<string, unknown>, id?: string) {
  const phone = normalizePhone(body.phone);
  const fields = [text(body.name, 120), text(body.email, 160), text(body.company, 120)];
  const tagIds = Array.isArray(body.tagIds)
    ? [...new Set(body.tagIds.filter((t): t is string => typeof t === "string"))].slice(0, 30)
    : [];
  if (id) await assertContact(ctx, id);
  const contactId = id ?? crypto.randomUUID();

  const write = id
    ? ctx.db
        .prepare(
          `UPDATE crm_contacts SET phone = ?, name = ?, email = ?, company = ?,
             created_by = COALESCE(created_by, ?),
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE account_id = ? AND id = ?`
        )
        .bind(phone, ...fields, ctx.userId, ctx.accountId, contactId)
    : ctx.db
        .prepare(
          `INSERT INTO crm_contacts (phone, name, email, company, account_id, id, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(phone, ...fields, ctx.accountId, contactId, ctx.userId);

  try {
    await ctx.db.batch([
      write,
      ctx.db
        .prepare("DELETE FROM crm_contact_tags WHERE account_id = ? AND contact_id = ?")
        .bind(ctx.accountId, contactId),
      // El SELECT solo inserta etiquetas que pertenecen a la cuenta.
      ...tagIds.map((tagId) =>
        ctx.db
          .prepare(
            `INSERT INTO crm_contact_tags (account_id, contact_id, tag_id)
             SELECT account_id, ?, id FROM crm_tags WHERE account_id = ? AND id = ?`
          )
          .bind(contactId, ctx.accountId, tagId)
      ),
    ]);
  } catch (err) {
    rethrowDuplicate(err, "Ya existe un contacto con ese teléfono.");
  }
  return { id: contactId };
}

export async function deleteContact(ctx: CrmContext, id: string) {
  await assertContact(ctx, id);
  // Borrado lógico: conserva conversaciones, mensajes y métricas de campañas sin disparar ON DELETE CASCADE
  await ctx.db
    .prepare(
      "UPDATE crm_contacts SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE account_id = ? AND id = ?"
    )
    .bind(ctx.accountId, id)
    .run();
  return { success: true };
}

export async function listNotes(ctx: CrmContext, contactId: string) {
  await assertContact(ctx, contactId);
  const res = await ctx.db
    .prepare(
      `SELECT n.id, n.note_text, n.created_at, u.full_name AS author
       FROM crm_contact_notes n LEFT JOIN users u ON u.id = n.user_id
       WHERE n.account_id = ? AND n.contact_id = ? ORDER BY n.created_at DESC LIMIT 100`
    )
    .bind(ctx.accountId, contactId)
    .all<CrmNote>();
  return { notes: res.results };
}

export async function addNote(ctx: CrmContext, contactId: string, body: Record<string, unknown>) {
  const note = text(body.text, 2000);
  if (!note) throw new CrmError("Escribe una nota.");
  await assertContact(ctx, contactId);
  await ctx.db
    .prepare(
      "INSERT INTO crm_contact_notes (id, account_id, contact_id, user_id, note_text) VALUES (?, ?, ?, ?, ?)"
    )
    .bind(crypto.randomUUID(), ctx.accountId, contactId, ctx.userId, note)
    .run();
  return { success: true };
}

export async function listTags(ctx: CrmContext) {
  const res = await ctx.db
    .prepare("SELECT id, name, color FROM crm_tags WHERE account_id = ? ORDER BY name")
    .bind(ctx.accountId)
    .all<CrmTag>();
  return { tags: res.results, canManage: ctx.role === "owner" };
}

export async function createTag(ctx: CrmContext, body: Record<string, unknown>) {
  const name = text(body.name, 40);
  if (!name) throw new CrmError("La etiqueta necesita un nombre.");
  const color =
    typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : "#4b2e52";
  const id = crypto.randomUUID();
  try {
    await ctx.db
      .prepare("INSERT INTO crm_tags (id, account_id, name, color) VALUES (?, ?, ?, ?)")
      .bind(id, ctx.accountId, name, color)
      .run();
  } catch (err) {
    rethrowDuplicate(err, "Ya existe una etiqueta con ese nombre.");
  }
  return { id, name, color };
}

export async function deleteTag(ctx: CrmContext, id: string) {
  const res = await ctx.db
    .prepare("DELETE FROM crm_tags WHERE account_id = ? AND id = ?")
    .bind(ctx.accountId, id)
    .run();
  if (!res.meta.changes) throw new CrmError("Etiqueta no encontrada.", 404);
  return { success: true };
}
