import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import {
  op_procesar_venta_pos,
  op_registrar_consumo_interno,
} from "@/lib/db/operations";
import { getLimaNow } from "@/lib/lima-time";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);

    const url = new URL(request.url);
    const date = url.searchParams.get("date") || getLimaNow().dateStr;

    const [productsRes, salesRes, itemsRes, movementsRes] = await env.DB.batch([
      env.DB.prepare(
        "SELECT * FROM products WHERE is_active = 1 ORDER BY in_shopping_list DESC, name ASC"
      ),
      env.DB.prepare(
        "SELECT * FROM pos_sales WHERE sale_date = ? ORDER BY created_at DESC"
      ).bind(date),
      env.DB.prepare(
        `SELECT psi.*
         FROM pos_sale_items psi
         JOIN pos_sales ps ON ps.id = psi.sale_id
         WHERE ps.sale_date = ?`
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

    const itemsBySale = new Map<string, any[]>();
    for (const item of (itemsRes.results ?? []) as any[]) {
      const arr = itemsBySale.get(item.sale_id) ?? [];
      arr.push(item);
      itemsBySale.set(item.sale_id, arr);
    }

    const sales = ((salesRes.results ?? []) as any[]).map((s) => ({
      ...s,
      items: itemsBySale.get(s.id) ?? [],
    }));

    return NextResponse.json({
      date,
      products: productsRes.results ?? [],
      sales,
      movements: movementsRes.results ?? [],
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error consultando POS/Inventario" },
      { status: err?.message?.startsWith("NO_AUTORIZADO") ? 401 : 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);
    const body = (await request.json()) as any;
    const action = body.action as string;

    if (action === "sale") {
      const sale = await op_procesar_venta_pos(env, user, body);
      return NextResponse.json({ success: true, sale });
    }

    if (action === "internal_consumption") {
      const prod = await op_registrar_consumo_interno(env, user, body);
      return NextResponse.json({ success: true, product: prod });
    }

    if (action === "stock_ingress" || action === "stock_adjust") {
      const qty = Math.round(Number(body.quantity || 0));
      if (qty === 0) {
        return NextResponse.json({ error: "Cantidad inválida." }, { status: 400 });
      }
      const lima = getLimaNow();
      const prod = await env.DB.prepare("SELECT * FROM products WHERE id = ?")
        .bind(body.productId)
        .first<any>();
      if (!prod) return NextResponse.json({ error: "Producto no encontrado." }, { status: 404 });

      if (action === "stock_ingress" && qty < 0) {
        return NextResponse.json({ error: "El ingreso debe ser positivo." }, { status: 400 });
      }
      if (prod.stock + qty < 0) {
        return NextResponse.json({ error: "El stock resultante no puede ser negativo." }, { status: 400 });
      }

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
          String(body.notes || (action === "stock_ingress" ? "Ingreso de mercadería" : "Ajuste manual")),
          user.id,
          lima.isoLima
        ),
      ]);
      const updated = await env.DB.prepare("SELECT * FROM products WHERE id = ?")
        .bind(prod.id)
        .first();
      return NextResponse.json({ success: true, product: updated });
    }

    if (action === "upsert_product") {
      const id = body.id || `prd-${crypto.randomUUID()}`;
      const name = String(body.name || "").trim();
      const barcode = body.barcode ? String(body.barcode).trim() : null;
      const category = String(body.category || "General").trim();
      const useType = body.useType || "venta";
      const unitMeasure = String(body.unitMeasure || "unidad").trim();
      const priceCents = Math.max(0, Math.round(Number(body.priceCents || 0)));
      const commissionCents = Math.max(0, Math.round(Number(body.commissionCents || 0)));
      const minStock = Math.max(0, Math.round(Number(body.minStock ?? 2)));
      const initialStock = Math.max(0, Math.round(Number(body.stock ?? 0)));

      if (!name) return NextResponse.json({ error: "Nombre obligatorio." }, { status: 400 });

      if (body.id) {
        await env.DB.prepare(
          `UPDATE products
           SET name = ?, barcode = ?, category = ?, use_type = ?, unit_measure = ?,
               price_cents = ?, commission_cents = ?, min_stock = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(name, barcode, category, useType, unitMeasure, priceCents, commissionCents, minStock, id)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO products (
            id, name, barcode, category, use_type, unit_measure,
            price_cents, commission_cents, stock, min_stock, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
          .bind(id, name, barcode, category, useType, unitMeasure, priceCents, commissionCents, initialStock, minStock)
          .run();
      }
      const saved = await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(id).first();
      return NextResponse.json({ success: true, product: saved });
    }

    return NextResponse.json({ error: "Acción no soportada." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error procesando operación POS" },
      { status: 400 }
    );
  }
}
