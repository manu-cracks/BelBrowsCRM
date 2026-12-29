import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestAppEnv } from "./helpers/d1-sqlite-harness";
import type { AppEnv } from "@/lib/cloudflare";
import type { SessionUser } from "@/lib/types";
import { AppError } from "@/lib/http-error";
import { getLimaNow } from "@/lib/lima-time";
import {
  op_aprobar_extorno_servicio,
  op_dashboard_consolidado,
  op_marcar_asistencia_qr,
  op_procesar_venta_pos,
  op_registrar_cita_completa,
  op_registrar_consumo_interno,
  op_registrar_pago_cita,
} from "@/lib/db/operations";

describe("QA Opción A — Batería Integral de 8 Módulos (SQLite D1 Real + 10 Migraciones)", () => {
  let env: AppEnv;
  let close: () => void;
  let ADMIN_USER: SessionUser;
  let RECEPTION_USER: SessionUser;

  beforeEach(async () => {
    const harness = createTestAppEnv();
    env = harness.env;
    close = harness.close;

    const adminRow = await env.DB.prepare(
      "SELECT id, username, full_name, role FROM users WHERE role = 'admin' LIMIT 1"
    ).first<SessionUser>();
    const recepRow = await env.DB.prepare(
      "SELECT id, username, full_name, role FROM users WHERE role = 'recepcionista' LIMIT 1"
    ).first<SessionUser>();
    ADMIN_USER = adminRow!;
    RECEPTION_USER = recepRow!;
  });

  afterEach(() => {
    close();
  });

  // -------------------------------------------------------------------------
  // MÓDULO 0: Integridad de Migraciones 0001..0010 y Seed
  // -------------------------------------------------------------------------
  it("M0: aplica las 10 migraciones y carga semilla de usuarios, servicios, especialistas y productos", async () => {
    const users = await env.DB.prepare("SELECT COUNT(*) AS c FROM users").first<{ c: number }>();
    const services = await env.DB.prepare("SELECT COUNT(*) AS c FROM services WHERE is_active = 1").first<{ c: number }>();
    const specialists = await env.DB.prepare("SELECT COUNT(*) AS c FROM specialists WHERE is_active = 1").first<{ c: number }>();
    const products = await env.DB.prepare("SELECT COUNT(*) AS c FROM products WHERE is_active = 1").first<{ c: number }>();

    expect(users?.c).toBeGreaterThanOrEqual(2);
    expect(services?.c).toBeGreaterThanOrEqual(5);
    expect(specialists?.c).toBeGreaterThanOrEqual(3);
    expect(products?.c).toBeGreaterThanOrEqual(2);
  });

  // -------------------------------------------------------------------------
  // MÓDULO 1 & 2: Agenda, Citas Multi-Servicio, Prorrateo, Pago Mixto +3% y Solapamientos
  // -------------------------------------------------------------------------
  it("M2: crea cita multi-servicio (Salón + Micro), cobra abono + saldo mixto (+3% tarjeta) y cuadra al céntimo", async () => {
    const today = getLimaNow().dateStr;
    const salonSrv = await env.DB.prepare(
      "SELECT id, price_cents FROM services WHERE business_unit = 'salon_spa' AND is_active = 1 LIMIT 1"
    ).first<{ id: string; price_cents: number }>();
    const microSrv = await env.DB.prepare(
      "SELECT id, price_cents FROM services WHERE business_unit = 'micropigmentacion' AND is_active = 1 LIMIT 1"
    ).first<{ id: string; price_cents: number }>();
    const spec1 = await env.DB.prepare(
      "SELECT id FROM specialists WHERE is_active = 1 ORDER BY rotation_order ASC LIMIT 1"
    ).first<{ id: string }>();
    const spec2 = await env.DB.prepare(
      "SELECT id FROM specialists WHERE is_active = 1 ORDER BY rotation_order ASC LIMIT 1 OFFSET 1"
    ).first<{ id: string }>();

    expect(salonSrv).toBeTruthy();
    expect(microSrv).toBeTruthy();

    const totalExpected = salonSrv!.price_cents + microSrv!.price_cents;
    const advance = 5000; // S/ 50.00 adelanto

    const appt = (await op_registrar_cita_completa(env, RECEPTION_USER, {
      modality: "cita_whatsapp",
      clientName: "María Prueba QA",
      clientPhone: "999111222",
      appointmentDate: today,
      startTime: "10:00",
      services: [
        { serviceId: salonSrv!.id, specialistId: spec2!.id },
        { serviceId: microSrv!.id, specialistId: spec1!.id },
      ],
      initialPayment: {
        amountCents: advance,
        method: "efectivo",
      },
    })) as any;

    expect(appt.total_price_cents).toBe(totalExpected);
    expect(appt.advance_amount_cents).toBe(advance);
    expect(appt.balance_cents).toBe(totalExpected - advance);
    expect(appt.payment_status).toBe("parcial");
    expect(appt.ticket_number).toBe("001-0000001");

    // Verificar prorrateo exacto y 0% comisión en micropigmentación
    const items = (
      await env.DB.prepare(
        "SELECT business_unit, commission_cents, advance_allocated_cents FROM appointment_services WHERE appointment_id = ?"
      )
        .bind(appt.id)
        .all<any>()
    ).results;

    const sumAllocated = items.reduce((acc, i) => acc + Number(i.advance_allocated_cents), 0);
    expect(sumAllocated).toBe(advance);
    const microItem = items.find((i) => i.business_unit === "micropigmentacion");
    expect(microItem?.commission_cents).toBe(0);

    // Cobrar saldo restante con PAGO MIXTO (Efectivo + Yape, en soles enteros exactos sin decimales)
    const remaining = totalExpected - advance;
    const cashPart = Math.floor(remaining / 200) * 100;
    const yapePart = remaining - cashPart;

    // Verificar que decimales (céntimos) son rechazados con HTTP 400
    await expect(
      op_registrar_pago_cita(env, RECEPTION_USER, {
        appointmentId: appt.id,
        amountCents: 1050, // S/ 10.50 -> debe rechazarse
        method: "efectivo",
      })
    ).rejects.toMatchObject({ status: 400 });

    const updated = (await op_registrar_pago_cita(env, RECEPTION_USER, {
      appointmentId: appt.id,
      amountCents: remaining,
      method: "mixto",
      cashCents: cashPart,
      yapeCents: yapePart,
    })) as any;

    expect(updated.balance_cents).toBe(0);
    expect(updated.payment_status).toBe("total");
    expect(updated.card_surcharge_cents).toBe(0);

    // Cuadre exacto en Dashboard del mismo día
    const dash = await op_dashboard_consolidado(env, { period: "diario", refDate: today });
    expect(dash.kpis.totalIncomeCents).toBe(totalExpected);
    expect(dash.kpis.netProfitCents).toBe(totalExpected);
    expect(
      dash.paymentBreakdown.efectivoCents + dash.paymentBreakdown.yapeCents
    ).toBe(totalExpected);
    expect(dash.paymentBreakdown.tarjetaSurchargeCents).toBe(0);
    expect(dash.paymentBreakdown.mixtoCount).toBe(1);
    expect(dash.kpis.avgTicketCents).toBe(totalExpected);
    expect(dash.comparison.prevLabel).toBe("vs ayer");
    expect(dash.dailyTrend.length).toBe(7);
    expect(dash.upcomingAppointments.length).toBeGreaterThanOrEqual(1);
    expect(dash.teamToday.length).toBeGreaterThanOrEqual(3);
    expect(dash.topServices.length).toBeGreaterThanOrEqual(1);
  });

  it("M2: bloquea solapamiento entre citas de la misma especialista y bloqueos largos (specialist_blocks)", async () => {
    const today = getLimaNow().dateStr;
    const srv = await env.DB.prepare("SELECT id FROM services WHERE is_active = 1 LIMIT 1").first<{ id: string }>();
    const spec = await env.DB.prepare("SELECT id FROM specialists WHERE is_active = 1 LIMIT 1").first<{ id: string }>();

    await op_registrar_cita_completa(env, RECEPTION_USER, {
      modality: "sin_cita",
      clientName: "Clienta 1",
      clientPhone: "999000111",
      appointmentDate: today,
      startTime: "11:00",
      services: [{ serviceId: srv!.id, specialistId: spec!.id }],
    });

    // Solapamiento exacto -> 409 SPECIALIST_OVERLAP
    await expect(
      op_registrar_cita_completa(env, RECEPTION_USER, {
        modality: "sin_cita",
        clientName: "Clienta 2",
        clientPhone: "999000222",
        appointmentDate: today,
        startTime: "11:15",
        services: [{ serviceId: srv!.id, specialistId: spec!.id }],
      })
    ).rejects.toMatchObject({ status: 409, code: "SPECIALIST_OVERLAP" });

    // Bloqueo largo (vacaciones/permiso) en fecha futura
    const blockedDate = "2026-12-30";
    await env.DB.prepare(
      "INSERT INTO specialist_blocks (id, specialist_id, start_date, end_date, reason, is_active, created_by) VALUES ('blk-1', ?, ?, ?, 'Descanso médico', 1, ?)"
    )
      .bind(spec!.id, blockedDate, blockedDate, ADMIN_USER.id)
      .run();

    await expect(
      op_registrar_cita_completa(env, RECEPTION_USER, {
        modality: "cita_whatsapp",
        clientName: "Clienta 3",
        clientPhone: "999000333",
        appointmentDate: blockedDate,
        startTime: "10:00",
        services: [{ serviceId: srv!.id, specialistId: spec!.id }],
      })
    ).rejects.toMatchObject({ status: 409 });
  });

  it("M2 [HALLAZGO EDGE]: detecta si dos servicios dentro de la MISMA cita solapan a la misma especialista", async () => {
    const today = getLimaNow().dateStr;
    const srv = await env.DB.prepare("SELECT id FROM services WHERE is_active = 1 LIMIT 1").first<{ id: string }>();
    const spec = await env.DB.prepare("SELECT id FROM specialists WHERE is_active = 1 LIMIT 1").first<{ id: string }>();

    // Dos servicios a las 14:00 para la misma especialista dentro de la misma cita
    await expect(
      op_registrar_cita_completa(env, RECEPTION_USER, {
        modality: "cita_whatsapp",
        clientName: "Clienta Intra-Solape",
        clientPhone: "999888777",
        appointmentDate: today,
        startTime: "14:00",
        services: [
          { serviceId: srv!.id, specialistId: spec!.id, startTime: "14:00" },
          { serviceId: srv!.id, specialistId: spec!.id, startTime: "14:00" },
        ],
      })
    ).rejects.toMatchObject({ status: 409 });
  });

  // -------------------------------------------------------------------------
  // MÓDULO 3: Extorno (RBAC + Cuadre de Método de Pago)
  // -------------------------------------------------------------------------
  it("M3: rechaza extorno si el usuario es recepcionista (403) y verifica método de reembolso en admin", async () => {
    const today = getLimaNow().dateStr;
    const srv = await env.DB.prepare("SELECT id, price_cents FROM services WHERE is_active = 1 LIMIT 1").first<{
      id: string;
      price_cents: number;
    }>();
    const spec = await env.DB.prepare("SELECT id FROM specialists WHERE is_active = 1 LIMIT 1").first<{ id: string }>();

    const appt = (await op_registrar_cita_completa(env, RECEPTION_USER, {
      modality: "cita_whatsapp",
      clientName: "Clienta Extorno Yape",
      clientPhone: "999444555",
      appointmentDate: today,
      startTime: "15:00",
      services: [{ serviceId: srv!.id, specialistId: spec!.id }],
      initialPayment: { amountCents: srv!.price_cents, method: "yape" },
    })) as any;

    const item = await env.DB.prepare("SELECT id FROM appointment_services WHERE appointment_id = ?")
      .bind(appt.id)
      .first<{ id: string }>();

    // Recepción NO puede aprobar extorno
    await expect(
      op_aprobar_extorno_servicio(env, RECEPTION_USER, {
        serviceItemId: item!.id,
        appointmentId: appt.id,
      })
    ).rejects.toMatchObject({ status: 403 });

    // Admin aprueba extorno
    const res = await op_aprobar_extorno_servicio(env, ADMIN_USER, {
      serviceItemId: item!.id,
      appointmentId: appt.id,
    });
    expect(res.refundCents).toBe(srv!.price_cents);

    // Verificar que Efectivo en Caja NO quede negativo por un pago que fue con Yape
    const dash = await op_dashboard_consolidado(env, { period: "diario", refDate: today });
    expect(dash.paymentBreakdown.efectivoCents).toBe(0);
    expect(dash.paymentBreakdown.yapeCents).toBe(0);
  });

  // -------------------------------------------------------------------------
  // MÓDULO 4: POS, Stock, Anti-Olvido, Descuento RBAC y Carrito Duplicado
  // -------------------------------------------------------------------------
  it("M4: procesa venta POS, descuenta stock, dispara alerta stock crítico y bloquea descuento > 20% a recepción", async () => {
    const prod = await env.DB.prepare(
      "SELECT id, price_cents, stock, min_stock FROM products WHERE use_type != 'consumo_interno' AND stock >= 2 LIMIT 1"
    ).first<{ id: string; price_cents: number; stock: number; min_stock: number }>();
    const spec = await env.DB.prepare("SELECT id FROM specialists WHERE is_active = 1 LIMIT 1").first<{ id: string }>();

    expect(prod).toBeTruthy();

    // Recepción intenta 25% descuento (en soles enteros) -> debe dar 403
    const over20WholeDiscount = Math.ceil((prod!.price_cents * 0.25) / 100) * 100;
    await expect(
      op_procesar_venta_pos(env, RECEPTION_USER, {
        paymentMethod: "efectivo",
        discountCents: over20WholeDiscount,
        items: [{ productId: prod!.id, quantity: 1, specialistId: spec!.id }],
      })
    ).rejects.toMatchObject({ status: 403 });

    // Venta válida que deja stock <= min_stock (ajustamos stock temporalmente a min_stock + 1)
    await env.DB.prepare("UPDATE products SET stock = ? WHERE id = ?")
      .bind(prod!.min_stock + 1, prod!.id)
      .run();

    // Tarjeta habilitada en POS con recargo automático +3%
    const cardSale = (await op_procesar_venta_pos(env, RECEPTION_USER, {
      clientName: "Clienta Tarjeta",
      paymentMethod: "tarjeta",
      items: [{ productId: prod!.id, quantity: 1, specialistId: spec!.id }],
    })) as any;
    expect(cardSale.payment_method).toBe("tarjeta");
    const cardNetBase = Number(cardSale.subtotal_cents) - Number(cardSale.discount_cents || 0);
    expect(cardSale.card_surcharge_cents).toBe(Math.round((cardNetBase * 3) / 100));
    expect(cardSale.total_charged_cents).toBe(cardNetBase + cardSale.card_surcharge_cents);

    // Reponer 1 unidad de stock para probar la alerta de stock mínimo con venta Yape
    await env.DB.prepare("UPDATE products SET stock = ?, in_shopping_list = 0 WHERE id = ?")
      .bind(prod!.min_stock + 1, prod!.id)
      .run();

    const sale = (await op_procesar_venta_pos(env, RECEPTION_USER, {
      clientName: "Clienta POS",
      paymentMethod: "yape",
      items: [{ productId: prod!.id, quantity: 1, specialistId: spec!.id }],
    })) as any;

    expect(sale.ticket_number).toBe("TK-00002");
    expect(sale.card_surcharge_cents).toBe(0);

    const updatedProd = await env.DB.prepare("SELECT stock, in_shopping_list FROM products WHERE id = ?")
      .bind(prod!.id)
      .first<{ stock: number; in_shopping_list: number }>();
    expect(updatedProd?.stock).toBe(prod!.min_stock);
    expect(updatedProd?.in_shopping_list).toBe(1);
  });

  it("M4 [HALLAZGO EDGE]: valida si errores de validación POS son AppError (400) y si bloquea producto duplicado en carrito", async () => {
    const prod = await env.DB.prepare(
      "SELECT id FROM products WHERE use_type != 'consumo_interno' LIMIT 1"
    ).first<{ id: string }>();
    await env.DB.prepare("UPDATE products SET stock = 3 WHERE id = ?").bind(prod!.id).run();

    // Carrito con el mismo producto 2 veces (2 + 2 = 4 > stock 3) debe devolver AppError 400 (no error SQL 500)
    try {
      await op_procesar_venta_pos(env, ADMIN_USER, {
        paymentMethod: "efectivo",
        items: [
          { productId: prod!.id, quantity: 2 },
          { productId: prod!.id, quantity: 2 },
        ],
      });
      expect.unreachable("Debió fallar por stock insuficiente");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).status).toBe(400);
    }

    // Consumo interno funciona y descuenta stock
    const afterConsumo = await op_registrar_consumo_interno(env, RECEPTION_USER, {
      productId: prod!.id,
      quantity: 1,
      specialistId: (await env.DB.prepare("SELECT id FROM specialists LIMIT 1").first<{ id: string }>())!.id,
      areaDestination: "Cabina Pestañas",
    });
    expect(afterConsumo?.stock).toBe(2);
  });

  // -------------------------------------------------------------------------
  // MÓDULO 5 & 6: Dashboard — Cuadre Caja vs Adelantos Futuros, Comisiones y Descuentos POS
  // -------------------------------------------------------------------------
  it("M6 [HALLAZGO FINANCIERO 1]: adelanto cobrado HOY para cita FUTURA debe cuadrar Arqueo vs Ingresos Totales", async () => {
    const today = getLimaNow().dateStr;
    const futureDate = "2026-12-29";
    const srv = await env.DB.prepare(
      "SELECT id, price_cents FROM services WHERE business_unit = 'salon_spa' AND is_active = 1 LIMIT 1"
    ).first<{ id: string; price_cents: number }>();
    const spec = await env.DB.prepare("SELECT id FROM specialists WHERE is_active = 1 LIMIT 1").first<{ id: string }>();

    await op_registrar_cita_completa(env, RECEPTION_USER, {
      modality: "cita_whatsapp",
      clientName: "Clienta Reserva Futura",
      clientPhone: "999777666",
      appointmentDate: futureDate,
      startTime: "10:00",
      services: [{ serviceId: srv!.id, specialistId: spec!.id }],
      initialPayment: { amountCents: 5000, method: "yape" },
    });

    const dashToday = await op_dashboard_consolidado(env, { period: "diario", refDate: today });
    // Hoy entraron S/ 50.00 en Yape
    expect(dashToday.paymentBreakdown.yapeCents).toBe(5000);
    // ¿Cuadra Ingresos Totales con el dinero que realmente entró hoy?
    expect(dashToday.kpis.totalIncomeCents).toBe(5000);
  });

  it("M6 [HALLAZGO FINANCIERO 2]: comisión en cita con adelanto parcial mínimo (S/ 10) no debería acreditar 100% de comisión", async () => {
    const today = getLimaNow().dateStr;
    const srv = await env.DB.prepare(
      "SELECT id, price_cents, commission_value FROM services WHERE business_unit = 'salon_spa' AND commission_value > 0 AND price_cents >= 5000 LIMIT 1"
    ).first<{ id: string; price_cents: number; commission_value: number }>();
    const spec = await env.DB.prepare("SELECT id FROM specialists WHERE is_active = 1 LIMIT 1").first<{ id: string }>();

    await op_registrar_cita_completa(env, RECEPTION_USER, {
      modality: "cita_whatsapp",
      clientName: "Clienta Adelanto S/10",
      clientPhone: "999333444",
      appointmentDate: today,
      startTime: "16:00",
      services: [{ serviceId: srv!.id, specialistId: spec!.id }],
      initialPayment: { amountCents: 1000, method: "efectivo" }, // Solo S/ 10
    });

    const dash = await op_dashboard_consolidado(env, { period: "diario", refDate: today });
    const rank = dash.specialistRanking.find((r) => r.specialistId === spec!.id);
    // La comisión no debería exceder lo cobrado ni acreditarse al 100% antes de completar el pago
    expect(rank?.servicesCommissionCents ?? 0).toBeLessThanOrEqual(1000);
  });

  it("M6 [HALLAZGO FINANCIERO 3]: descuento en POS debe coincidir entre posIncomeCents y posRevenueCents del ranking", async () => {
    const today = getLimaNow().dateStr;
    const prod = await env.DB.prepare(
      "SELECT id, price_cents FROM products WHERE use_type != 'consumo_interno' AND stock >= 1 LIMIT 1"
    ).first<{ id: string; price_cents: number }>();
    const spec = await env.DB.prepare("SELECT id FROM specialists WHERE is_active = 1 LIMIT 1").first<{ id: string }>();

    const discount = 1000; // S/ 10 de descuento
    await op_procesar_venta_pos(env, ADMIN_USER, {
      paymentMethod: "efectivo",
      discountCents: discount,
      items: [{ productId: prod!.id, quantity: 1, specialistId: spec!.id }],
    });

    const dash = await op_dashboard_consolidado(env, { period: "diario", refDate: today });
    const rank = dash.specialistRanking.find((r) => r.specialistId === spec!.id);
    expect(dash.kpis.posIncomeCents).toBe(prod!.price_cents - discount);
    expect(rank?.posRevenueCents).toBe(dash.kpis.posIncomeCents);
  });

  it("M5: egresos activos restan de Ganancia Neta Real y al anularse dejan de restar", async () => {
    const today = getLimaNow().dateStr;
    await env.DB.prepare(
      "INSERT INTO expenses (id, expense_date, category, description, amount_cents, payment_method, status, registered_by, created_at) VALUES ('exp-qa-1', ?, 'Insumos', 'Algodón QA', 2500, 'efectivo', 'ACTIVO', ?, datetime('now'))"
    )
      .bind(today, ADMIN_USER.id)
      .run();

    const dashBefore = await op_dashboard_consolidado(env, { period: "diario", refDate: today });
    expect(dashBefore.kpis.expensesTotalCents).toBe(2500);
    expect(dashBefore.kpis.netProfitCents).toBe(-2500);

    await env.DB.prepare("UPDATE expenses SET status = 'ANULADO' WHERE id = 'exp-qa-1'").run();
    const dashAfter = await op_dashboard_consolidado(env, { period: "diario", refDate: today });
    expect(dashAfter.kpis.expensesTotalCents).toBe(0);
    expect(dashAfter.kpis.netProfitCents).toBe(0);
  });

  // -------------------------------------------------------------------------
  // MÓDULO 7: Asistencia QR (Ciclo completo y códigos de error HTTP)
  // -------------------------------------------------------------------------
  it("M7: ejecuta ciclo completo Entrada -> Pausa -> Fin Pausa -> Salida y valida errores HTTP", async () => {
    const spec = await env.DB.prepare("SELECT qr_code FROM specialists WHERE is_active = 1 LIMIT 1").first<{
      qr_code: string;
    }>();

    const r1 = await op_marcar_asistencia_qr(env, { qrOrSpecialistId: spec!.qr_code, action: "entrada" });
    expect(r1.action).toBe("entrada");

    // Doble entrada debe fallar con AppError 409 (no Error genérico 500)
    try {
      await op_marcar_asistencia_qr(env, { qrOrSpecialistId: spec!.qr_code, action: "entrada" });
      expect.unreachable("Debió rechazar doble entrada");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
    }

    const r2 = await op_marcar_asistencia_qr(env, {
      qrOrSpecialistId: spec!.qr_code,
      action: "pausa_inicio",
      reason: "almuerzo",
    });
    expect(r2.action).toBe("pausa_inicio");

    const r3 = await op_marcar_asistencia_qr(env, { qrOrSpecialistId: spec!.qr_code, action: "pausa_fin" });
    expect(r3.action).toBe("pausa_fin");

    const r4 = await op_marcar_asistencia_qr(env, { qrOrSpecialistId: spec!.qr_code, action: "salida" });
    expect(r4.action).toBe("salida");
  });

  // -------------------------------------------------------------------------
  // MÓDULO 8: CRM Contactos y Búsqueda FTS5
  // -------------------------------------------------------------------------
  it("M8: inserta contacto CRM y verifica índice FTS5 en tiempo real", async () => {
    await env.DB.prepare(
      "INSERT INTO crm_contacts (id, account_id, phone, name, company, created_by) VALUES ('cnt-qa-1', 'belbros', '51987654321', 'Valeria Mendoza QA', 'Clienta VIP microblading', ?)"
    )
      .bind(ADMIN_USER.id)
      .run();

    const found = await env.DB.prepare(
      "SELECT c.id, c.name FROM crm_contacts_fts f JOIN crm_contacts c ON c.rowid = f.rowid WHERE crm_contacts_fts MATCH 'Valeria*'"
    ).first<{ id: string; name: string }>();

    expect(found?.id).toBe("cnt-qa-1");
    expect(found?.name).toBe("Valeria Mendoza QA");
  });
});
