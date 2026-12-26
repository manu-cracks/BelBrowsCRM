import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { recordAuditLog } from "@/lib/audit";
import { AppError, handleApiError } from "@/lib/http-error";
import { withIdempotency } from "@/lib/idempotency";
import { invalidateDashboardCache } from "@/lib/kv-cache";
import {
  op_procesar_venta_pos,
  op_registrar_consumo_interno,
} from "@/lib/db/operations";
import { getLimaNow } from "@/lib/lima-time";
import { isAdminRole } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    const url = new URL(request.url);
    const rawDate = url.searchParams.get("date");
    const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getLimaNow().dateStr;

    const [productsRes, salesRes, itemsRes, movementsRes] = await env.DB.batch([
      env.DB.prepare(
        "SELECT * FROM products WHERE is_active = 1 ORDER BY in_shopping_list DESC, name ASC LIMIT 500"
      ),
      env.DB.prepare(
        "SELECT * FROM pos_sales WHERE sale_date = ? ORDER BY created_at DESC LIMIT 300"
      ).bind(date),
      env.DB.prepare(
        `SELECT psi.*
         FROM pos_sale_items psi
         JOIN pos_sales ps ON ps.id = psi.sale_id
         WHERE ps.sale_date = ?
         LIMIT 2000`
      ).bind(date),
      env.DB.prepare(
        `SELECT m.*, p.name AS product_name, sp.full_name AS specialist_name
         FROM inventory_movements m
         JOIN products p ON p.id = m.product_id
         LEFT JOIN specialists sp ON sp.id = m.specialist_id
         ORDER BY m.created_at DESC
         LIMIT 80`
      ),
    ]);

    const itemsBySale = new Map<string, Record<string, unknown>[]>();
    for (const item of (itemsRes.results ?? []) as Record<string, unknown>[]) {
      const saleId = String(item.sale_id);
      const arr = itemsBySale.get(saleId) ?? [];
      arr.push(item);
      itemsBySale.set(saleId, arr);
    }

    const sales = ((salesRes.results ?? []) as Record<string, unknown>[]).map((s) => ({
      ...s,
      items: itemsBySale.get(String(s.id)) ?? [],
    }));

    let imageIndex: Record<string, number> = {};
    if (env.BELL_PRO_KV) {
      try {
        const raw = (await env.BELL_PRO_KV.get("pos:product_images_v1", "json")) as Record<
          string,
          number
        > | null;
        if (raw && typeof raw === "object") imageIndex = raw;
      } catch {
        // Ignorar fallo de lectura KV
      }
    }

    const products = ((productsRes.results ?? []) as Record<string, unknown>[]).map((p) => {
      const pid = String(p.id);
      const ver = imageIndex[pid];
      return {
        ...p,
        image_url: ver ? `/api/pos/product-image/${pid}?v=${ver}` : null,
      };
    });

    return NextResponse.json({
      date,
      products,
      sales,
      movements: movementsRes.results ?? [],
    });
  } catch (err) {
    return handleApiError(err, "pos.get", request, "Error consultando POS/Inventario.");
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppError("Cuerpo de solicitud inválido.", 400);
    }
    const action = String(body.action || "");

    if (action === "sale") {
      return await withIdempotency(env.DB, `pos_sale:${user.id}`, request, async () => {
        const sale = await op_procesar_venta_pos(env, user, body as Parameters<typeof op_procesar_venta_pos>[2]);
        await recordAuditLog(env.DB, {
          userId: user.id,
          action: "pos.sale",
          entityType: "pos_sales",
          entityId: (sale as { id?: string } | null)?.id,
          request,
        });
        await invalidateDashboardCache(env.BELL_PRO_KV);
        return { body: { success: true, sale } };
      });
    }

    if (action === "internal_consumption") {
      return await withIdempotency(env.DB, `pos_consumption:${user.id}`, request, async () => {
        const prod = await op_registrar_consumo_interno(
          env,
          user,
          body as Parameters<typeof op_registrar_consumo_interno>[2]
        );
        return { body: { success: true, product: prod } };
      });
    }

    if (action === "stock_ingress" || action === "stock_adjust") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo la Administradora puede ingresar o ajustar stock.", 403);
      }
      const qty = Math.round(Number(body.quantity || 0));
      if (!Number.isFinite(qty) || qty === 0 || Math.abs(qty) > 100000) {
        throw new AppError("Cantidad inválida.", 400);
      }
      const lima = getLimaNow();
      const prod = await env.DB.prepare("SELECT * FROM products WHERE id = ?")
        .bind(String(body.productId || ""))
        .first<{ id: string; stock: number }>();
      if (!prod) throw new AppError("Producto no encontrado.", 404);

      if (action === "stock_ingress" && qty < 0) {
        throw new AppError("El ingreso debe ser positivo.", 400);
      }
      if (prod.stock + qty < 0) {
        throw new AppError("El stock resultante no puede ser negativo.", 400);
      }

      const notes = String(
        body.notes || (action === "stock_ingress" ? "Ingreso de mercadería" : "Ajuste manual")
      )
        .trim()
        .slice(0, 300);

      await env.DB.batch([
        env.DB.prepare("UPDATE products SET stock = stock + ? WHERE id = ?").bind(qty, prod.id),
        env.DB.prepare(
          `INSERT INTO inventory_movements (
            id, product_id, movement_type, quantity, area_destination, notes, registered_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          `mov-${crypto.randomUUID()}`,
          prod.id,
          action === "stock_ingress" ? "INGRESO" : "AJUSTE",
          Math.abs(qty),
          "Almacén",
          notes,
          user.id,
          lima.isoLima
        ),
      ]);
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: `pos.${action}`,
        entityType: "products",
        entityId: prod.id,
        details: { qty, notes },
        request,
      });
      const updated = await env.DB.prepare("SELECT * FROM products WHERE id = ?")
        .bind(prod.id)
        .first();
      return NextResponse.json({ success: true, product: updated });
    }

    if (action === "upsert_product") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo la Administradora puede crear o editar productos.", 403);
      }
      const id = body.id ? String(body.id) : `prd-${crypto.randomUUID()}`;
      const name = String(body.name || "").trim().slice(0, 140);
      const barcode = body.barcode ? String(body.barcode).trim().slice(0, 64) : null;
      const category = String(body.category || "General").trim().slice(0, 80);
      const useType = String(body.useType || "venta");
      if (!["venta", "consumo_interno", "mixto"].includes(useType)) {
        throw new AppError("Tipo de uso inválido.", 400);
      }
      const unitMeasure = String(body.unitMeasure || "unidad").trim().slice(0, 40);
      const priceCents = Math.max(0, Math.round(Number(body.priceCents || 0)));
      const commissionCents = Math.max(0, Math.round(Number(body.commissionCents || 0)));
      const minStock = Math.max(0, Math.round(Number(body.minStock ?? 2)));
      const initialStock = Math.max(0, Math.round(Number(body.stock ?? 0)));

      if (!name) throw new AppError("Nombre obligatorio.", 400);

      if (body.id) {
        const res = await env.DB.prepare(
          `UPDATE products
           SET name = ?, barcode = ?, category = ?, use_type = ?, unit_measure = ?,
               price_cents = ?, commission_cents = ?, min_stock = ?,
               in_shopping_list = CASE WHEN stock <= ? THEN 1 ELSE 0 END,
               updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(name, barcode, category, useType, unitMeasure, priceCents, commissionCents, minStock, minStock, id)
          .run();
        if ((res.meta?.changes ?? 0) === 0) {
          throw new AppError("Producto no encontrado.", 404);
        }
      } else {
        await env.DB.prepare(
          `INSERT INTO products (
            id, name, barcode, category, use_type, unit_measure,
            price_cents, commission_cents, stock, min_stock, in_shopping_list, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
          .bind(
            id,
            name,
            barcode,
            category,
            useType,
            unitMeasure,
            priceCents,
            commissionCents,
            initialStock,
            minStock,
            initialStock <= minStock ? 1 : 0
          )
          .run();
      }
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: body.id ? "pos.update_product" : "pos.create_product",
        entityType: "products",
        entityId: id,
        details: { name, priceCents, commissionCents },
        request,
      });
      const saved = await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(id).first();
      return NextResponse.json({ success: true, product: saved });
    }

    if (action === "archive_product") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo la Administradora puede eliminar/archivar productos.", 403);
      }
      const productId = String(body.productId || "").trim();
      if (!productId) {
        throw new AppError("productId es obligatorio.", 400);
      }
      const prod = await env.DB.prepare("SELECT id, name FROM products WHERE id = ?")
        .bind(productId)
        .first<{ id: string; name: string }>();
      if (!prod) {
        throw new AppError("Producto no encontrado.", 404);
      }
      await env.DB.prepare(
        "UPDATE products SET is_active = 0, in_shopping_list = 0, updated_at = datetime('now') WHERE id = ?"
      )
        .bind(productId)
        .run();

      // Limpiar imagen en R2 e índice KV para no dejar archivos huérfanos
      if (env.MEDIA) {
        await env.MEDIA.delete(`products/${productId}.webp`).catch(() => undefined);
      }
      if (env.BELL_PRO_KV) {
        try {
          const raw = (await env.BELL_PRO_KV.get("pos:product_images_v1", "json")) as Record<
            string,
            number
          > | null;
          if (raw && productId in raw) {
            delete raw[productId];
            await env.BELL_PRO_KV.put("pos:product_images_v1", JSON.stringify(raw));
          }
        } catch {
          // No bloquear
        }
      }
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "pos.archive_product",
        entityType: "products",
        entityId: productId,
        details: { name: prod.name },
        request,
      });
      return NextResponse.json({ success: true, id: productId });
    }

    throw new AppError("Acción no soportada.", 400);
  } catch (err) {
    return handleApiError(err, "pos.post", request, "Error procesando operación POS.");
  }
}
