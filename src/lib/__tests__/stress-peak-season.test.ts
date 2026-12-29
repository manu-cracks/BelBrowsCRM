import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestAppEnv } from "./helpers/d1-sqlite-harness";
import type { AppEnv } from "@/lib/cloudflare";
import type { SessionUser } from "@/lib/types";
import { AppError } from "@/lib/http-error";
import {
  op_ajustar_asistencia_manual,
  op_dashboard_consolidado,
  op_marcar_asistencia_qr,
  op_procesar_venta_pos,
  op_registrar_cita_completa,
} from "@/lib/db/operations";

describe("Estrés de Temporada Alta (Aglomeración 200+ operaciones sobre D1 SQLite real)", () => {
  let env: AppEnv;
  let close: () => void;
  let ADMIN_USER: SessionUser;

  beforeEach(async () => {
    const harness = createTestAppEnv();
    env = harness.env;
    close = harness.close;

    const adminRow = await env.DB.prepare(
      "SELECT id, username, full_name, role FROM users WHERE role = 'admin' LIMIT 1"
    ).first<SessionUser>();
    ADMIN_USER = adminRow!;
  });

  afterEach(() => {
    close();
  });

  it("soporta 180 citas + 50 ventas POS + 30 egresos en temporada alta con cuadre contable exacto al Sol", async () => {
    const t0 = Date.now();

    const salonSrv = await env.DB.prepare(
      "SELECT * FROM services WHERE business_unit = 'salon_spa' AND is_active = 1 LIMIT 1"
    ).first<any>();
    const microSrv = await env.DB.prepare(
      "SELECT * FROM services WHERE business_unit = 'micropigmentacion' AND is_active = 1 LIMIT 1"
    ).first<any>();
    const specs = (
      await env.DB.prepare("SELECT * FROM specialists WHERE is_active = 1 ORDER BY rotation_order ASC").all<any>()
    ).results;
    const prod = await env.DB.prepare("SELECT * FROM products WHERE is_active = 1 LIMIT 1").first<any>();

    expect(salonSrv).toBeTruthy();
    expect(specs.length).toBeGreaterThanOrEqual(2);
    expect(prod).toBeTruthy();

    // Asegurar stock exacto de 50 unidades para la prueba de agotamiento
    await env.DB.prepare("UPDATE products SET stock = 50 WHERE id = ?").bind(prod.id).run();

    // Verificar que por defecto los domingos están deshabilitados (2026-12-06 es domingo)
    await expect(
      op_registrar_cita_completa(env, ADMIN_USER, {
        clientName: "Clienta Domingo",
        clientPhone: "999000000",
        appointmentDate: "2026-12-06",
        startTime: "10:00",
        modality: "cita_whatsapp",
        initialPayment: { method: "efectivo", amountCents: Number(salonSrv.price_cents) },
        services: [{ serviceId: salonSrv.id, specialistId: specs[0].id }],
      })
    ).rejects.toMatchObject({ status: 400 });

    // Habilitar domingos temporalmente para simular 15 días pico consecutivos
    await env.DB.prepare("UPDATE attendance_settings SET sunday_enabled = 1 WHERE id = 1").run();
    await env.BELL_PRO_KV?.delete("cfg:attendance_settings:v1");

    // 1. Registrar 180 citas distribuidas en 15 días pico (12 citas/día sin solapar)
    let expectedAppointmentsCents = 0;
    let expectedCashCents = 0;
    let expectedYapeCents = 0;

    for (let dayIdx = 0; dayIdx < 15; dayIdx++) {
      const dateStr = `2026-12-${String(dayIdx + 1).padStart(2, "0")}`;
      for (let slotIdx = 0; slotIdx < 12; slotIdx++) {
        const spec = specs[slotIdx % specs.length];
        const slotBlock = Math.floor(slotIdx / specs.length);
        const startHour = 9 + slotBlock * 2;
        const startTime = `${String(startHour).padStart(2, "0")}:00`;
        const useMicro = slotIdx % 5 === 0 && microSrv;
        const srv = useMicro ? microSrv : salonSrv;
        const priceCents = Number(srv.price_cents);

        const mod = slotIdx % 3;
        const paymentMethod = mod === 0 ? "efectivo" : mod === 1 ? "yape" : "mixto";
        const cashPart = paymentMethod === "mixto" ? Math.floor(priceCents / 200) * 100 : 0;
        const yapePart = paymentMethod === "mixto" ? priceCents - cashPart : 0;

        await op_registrar_cita_completa(env, ADMIN_USER, {
          clientName: `Clienta Pico D${dayIdx + 1}-S${slotIdx + 1}`,
          clientPhone: `999${String(dayIdx).padStart(2, "0")}${String(slotIdx).padStart(4, "0")}`,
          appointmentDate: dateStr,
          startTime,
          modality: "cita_whatsapp",
          initialPayment: {
            method: paymentMethod,
            amountCents: priceCents,
            cashCents: cashPart,
            yapeCents: yapePart,
          },
          services: [
            {
              serviceId: srv.id,
              specialistId: spec.id,
            },
          ],
        });

        expectedAppointmentsCents += priceCents;
        if (paymentMethod === "efectivo") expectedCashCents += priceCents;
        else if (paymentMethod === "yape") expectedYapeCents += priceCents;
        else {
          expectedCashCents += cashPart;
          expectedYapeCents += yapePart;
        }
      }
    }

    // 2. Ejecutar 50 ventas POS consecutivas (agotando exactamente el stock de 50 a 0)
    let expectedPosCents = 0;
    const prodPriceCents = Number(prod.price_cents);
    for (let i = 0; i < 50; i++) {
      const method = i % 2 === 0 ? "efectivo" : "yape";
      await op_procesar_venta_pos(env, ADMIN_USER, {
        paymentMethod: method,
        items: [{ productId: prod.id, quantity: 1 }],
      });
      expectedPosCents += prodPriceCents;
      if (method === "efectivo") expectedCashCents += prodPriceCents;
      else expectedYapeCents += prodPriceCents;
    }

    // Verificar que el stock llegó exactamente a 0 y la venta #51 es rechazada con 400
    const updatedProd = await env.DB.prepare("SELECT stock FROM products WHERE id = ?")
      .bind(prod.id)
      .first<{ stock: number }>();
    expect(updatedProd?.stock).toBe(0);

    await expect(
      op_procesar_venta_pos(env, ADMIN_USER, {
        paymentMethod: "efectivo",
        items: [{ productId: prod.id, quantity: 1 }],
      })
    ).rejects.toThrow(AppError);

    // 3. Registrar 30 egresos (15 efectivo + 15 yape) de S/ 20 c/u = S/ 600
    let expectedExpensesCents = 0;
    for (let i = 0; i < 30; i++) {
      const expDate = `2026-12-${String((i % 15) + 1).padStart(2, "0")}`;
      await env.DB.prepare(
        `INSERT INTO expenses (id, expense_date, category, description, amount_cents, payment_method, status, registered_by, created_at)
         VALUES (?, ?, 'Insumos', ?, 2000, ?, 'ACTIVO', ?, datetime('now'))`
      )
        .bind(`exp-stress-${i}`, expDate, `Compra estrés #${i}`, i % 2 === 0 ? "efectivo" : "yape", ADMIN_USER.id)
        .run();
      expectedExpensesCents += 2000;
    }

    // 4. Consultar Dashboard consolidado del mes completo y validar cuadre exacto al Sol
    const tDash = Date.now();
    const dash = await op_dashboard_consolidado(env, { period: "mensual", refDate: "2026-12-10" });
    const dashMs = Date.now() - tDash;
    const totalMs = Date.now() - t0;

    const totalExpectedIncome = expectedAppointmentsCents + expectedPosCents;
    expect(dash.kpis.totalIncomeCents).toBe(totalExpectedIncome);
    expect(dash.kpis.expensesTotalCents).toBe(expectedExpensesCents);
    expect(dash.kpis.netProfitCents).toBe(totalExpectedIncome - expectedExpensesCents);
    expect(dash.paymentBreakdown.efectivoCents).toBe(expectedCashCents);
    expect(dash.paymentBreakdown.yapeCents).toBe(expectedYapeCents);
    expect(dash.paymentBreakdown.efectivoCents + dash.paymentBreakdown.yapeCents).toBe(
      dash.kpis.totalIncomeCents
    );
    // Todos los montos en Soles enteros (múltiplos de 100 céntimos)
    expect(dash.kpis.totalIncomeCents % 100).toBe(0);
    expect(dash.kpis.netProfitCents % 100).toBe(0);
    // Dashboard bajo 260 operaciones debe responder ultra rápido (< 500ms)
    expect(dashMs).toBeLessThan(500);
    expect(totalMs).toBeLessThan(10000);
  });

  it("valida flujo Kiosco QR auto-detección y ajuste manual auditable de asistencia", async () => {
    const spec = await env.DB.prepare("SELECT * FROM specialists WHERE is_active = 1 LIMIT 1").first<any>();
    expect(spec).toBeTruthy();

    // 1er escaneo auto -> Entrada
    const r1 = await op_marcar_asistencia_qr(env, { qrOrSpecialistId: spec.qr_code, action: "auto" });
    expect(r1.action).toBe("entrada");
    expect(r1.autoDetected).toBe(true);

    // Ajuste manual auditable (cambia entrada a 09:30, salida a 21:30, 30m pausa)
    const adj = await op_ajustar_asistencia_manual(env, {
      specialistId: spec.id,
      workDate: "2026-12-10",
      checkIn: "09:30",
      checkOut: "21:30",
      absenceMinutes: 30,
      notes: "Validado con cámara de recepción",
    });
    expect(adj.after.check_in).toBe("09:30");
    expect(adj.after.check_out).toBe("21:30");
    expect(adj.after.tardy_minutes).toBeGreaterThan(0);

    // Rechaza ajuste sin observación obligatoria
    await expect(
      op_ajustar_asistencia_manual(env, {
        specialistId: spec.id,
        workDate: "2026-12-10",
        checkIn: "09:00",
        checkOut: "18:00",
        notes: "",
      })
    ).rejects.toThrow(AppError);
  });
});
