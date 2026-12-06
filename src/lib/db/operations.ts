import type { AppEnv } from "../cloudflare";
import {
  calculateCardSurchargeCents,
  calculateServiceCommissionCents,
  distributeAdvanceStrictInteger,
} from "../finance-math";
import {
  getCachedAttendanceSettings,
  getCachedBonusSettings,
  getCachedSalonConfig,
} from "../kv-cache";
import {
  calculatePunctuality,
  calculateShiftMetrics,
  getLimaNow,
  getShiftForDate,
  minutesToTime,
  resolvePeriodRange,
  timeToMinutes,
} from "../lima-time";
import type {
  AppointmentModality,
  BreakReason,
  DashboardSummary,
  PaymentMethod,
  PeriodType,
  ProductRecord,
  SessionUser,
} from "../types";

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function buildPaymentSplit(params: {
  method: PaymentMethod;
  baseAmountCents: number;
  cashCents?: number;
  yapeCents?: number;
  cardCents?: number;
  surchargePct: number;
}) {
  const { method, baseAmountCents, surchargePct } = params;
  let cash = 0;
  let yape = 0;
  let cardBase = 0;

  if (method === "efectivo") {
    cash = baseAmountCents;
  } else if (method === "yape") {
    yape = baseAmountCents;
  } else if (method === "tarjeta") {
    cardBase = baseAmountCents;
  } else {
    cash = Math.max(0, Math.round(params.cashCents ?? 0));
    yape = Math.max(0, Math.round(params.yapeCents ?? 0));
    cardBase = Math.max(0, Math.round(params.cardCents ?? 0));
    if (cash + yape + cardBase !== baseAmountCents) {
      throw new Error("En pago mixto, la suma de efectivo + Yape + tarjeta debe igualar el monto base.");
    }
  }

  const cardSurchargeCents = calculateCardSurchargeCents(cardBase, surchargePct);
  const totalChargedCents = baseAmountCents + cardSurchargeCents;

  return {
    cashCents: cash,
    yapeCents: yape,
    cardBaseCents: cardBase,
    cardSurchargeCents,
    totalChargedCents,
  };
}

// ============================================================================
// 1. op_registrar_cita_completa
// ============================================================================
export async function op_registrar_cita_completa(
  env: AppEnv,
  user: SessionUser,
  input: {
    modality: AppointmentModality;
    clientName: string;
    clientPhone: string;
    appointmentDate: string;
    startTime: string;
    notes?: string;
    services: Array<{
      serviceId: string;
      specialistId: string;
      startTime?: string;
    }>;
    initialPayment?: {
      amountCents: number;
      method: PaymentMethod;
      cashCents?: number;
      yapeCents?: number;
      cardCents?: number;
    };
  }
) {
  if (!input.clientName.trim() || !input.clientPhone.trim()) {
    throw new Error("Nombre completo y celular de la clienta son obligatorios.");
  }
  if (!input.services || input.services.length === 0) {
    throw new Error("Debes seleccionar al menos un servicio para la cita.");
  }

  const config = await getCachedSalonConfig(env);
  const lima = getLimaNow();

  const serviceIds = [...new Set(input.services.map((s) => s.serviceId))];
  const placeholders = serviceIds.map(() => "?").join(",");
  const srvRes = await env.DB.prepare(
    `SELECT s.*, c.name AS category_name, sc.name AS subcategory_name
     FROM services s
     JOIN service_categories c ON c.id = s.category_id
     LEFT JOIN service_subcategories sc ON sc.id = s.subcategory_id
     WHERE s.id IN (${placeholders}) AND s.is_active = 1`
  )
    .bind(...serviceIds)
    .all<any>();

  const serviceMap = new Map<string, any>();
  for (const row of srvRes.results ?? []) {
    serviceMap.set(row.id, row);
  }

  const specIds = [...new Set(input.services.map((s) => s.specialistId))];
  const specPlaceholders = specIds.map(() => "?").join(",");
  const specRes = await env.DB.prepare(
    `SELECT id, full_name FROM specialists WHERE id IN (${specPlaceholders}) AND is_active = 1`
  )
    .bind(...specIds)
    .all<{ id: string; full_name: string }>();

  const specMap = new Map<string, string>();
  for (const row of specRes.results ?? []) {
    specMap.set(row.id, row.full_name);
  }

  // Validar permisos largos de las especialistas en la fecha
  const blockRes = await env.DB.prepare(
    `SELECT specialist_id, reason FROM specialist_blocks
     WHERE specialist_id IN (${specPlaceholders}) AND is_active = 1 AND ? BETWEEN start_date AND end_date`
  )
    .bind(...specIds, input.appointmentDate)
    .all<{ specialist_id: string; reason: string }>();

  if ((blockRes.results ?? []).length > 0) {
    const b = blockRes.results![0];
    const name = specMap.get(b.specialist_id) || "Especialista";
    throw new Error(`${name} tiene permiso/bloqueo programado en esa fecha (${b.reason}).`);
  }

  let cursorMin = timeToMinutes(input.startTime);
  let totalPriceCents = 0;
  let totalDuration = 0;

  const resolvedItems = input.services.map((item) => {
    const srv = serviceMap.get(item.serviceId);
    if (!srv) throw new Error(`Servicio inválido o inactivo: ${item.serviceId}`);
    const specName = specMap.get(item.specialistId);
    if (!specName) throw new Error(`Especialista inválido o inactivo: ${item.specialistId}`);

    const startMin = item.startTime ? timeToMinutes(item.startTime) : cursorMin;
    const endMin = startMin + Number(srv.duration_minutes);
    cursorMin = endMin;

    totalPriceCents += Number(srv.price_cents);
    totalDuration += Number(srv.duration_minutes);

    const commissionCents = calculateServiceCommissionCents({
      businessUnit: srv.business_unit,
      priceCents: Number(srv.price_cents),
      commissionType: srv.commission_type,
      commissionValue: Number(srv.commission_value),
    });

    return {
      id: newId("asrv"),
      service: srv,
      specialistId: item.specialistId,
      specialistName: specName,
      startTime: minutesToTime(startMin),
      endTime: minutesToTime(endMin),
      commissionCents,
    };
  });

  const overallEndTime = minutesToTime(
    Math.max(...resolvedItems.map((i) => timeToMinutes(i.endTime)))
  );

  const advanceCents = Math.min(
    totalPriceCents,
    Math.max(0, Math.round(input.initialPayment?.amountCents ?? 0))
  );
  const balanceCents = Math.max(0, totalPriceCents - advanceCents);
  const paymentStatus =
    advanceCents >= totalPriceCents && totalPriceCents > 0
      ? "total"
      : advanceCents > 0
        ? "parcial"
        : "sin_pago";

  const allocatedAdvances = distributeAdvanceStrictInteger(
    resolvedItems.map((r) => ({ price_cents: Number(r.service.price_cents) })),
    advanceCents
  );

  let paymentSplit: ReturnType<typeof buildPaymentSplit> | null = null;
  if (advanceCents > 0 && input.initialPayment) {
    paymentSplit = buildPaymentSplit({
      method: input.initialPayment.method,
      baseAmountCents: advanceCents,
      cashCents: input.initialPayment.cashCents,
      yapeCents: input.initialPayment.yapeCents,
      cardCents: input.initialPayment.cardCents,
      surchargePct: config.card_surcharge_pct,
    });
  }

  const appointmentId = newId("appt");
  const code = `BP-${Math.floor(10000 + Math.random() * 89999)}`;

  const stmts: D1PreparedStatement[] = [];

  if (paymentSplit) {
    stmts.push(
      env.DB.prepare(
        "UPDATE ticket_sequences SET current_val = current_val + 1 WHERE seq_name = 'appointment_ticket'"
      )
    );
    stmts.push(
      env.DB.prepare(
        `INSERT INTO appointments (
          id, appointment_code, modality, client_name, client_phone,
          appointment_date, start_time, end_time, total_duration_minutes,
          total_price_cents, advance_amount_cents, balance_cents, card_surcharge_cents,
          payment_status, ticket_number, ticket_issued_at, status, notes, created_by
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, (SELECT printf('001-%07d', current_val) FROM ticket_sequences WHERE seq_name = 'appointment_ticket'), ?, 'programada', ?, ?
        )`
      ).bind(
        appointmentId,
        code,
        input.modality,
        input.clientName.trim(),
        input.clientPhone.trim(),
        input.appointmentDate,
        input.startTime,
        overallEndTime,
        totalDuration,
        totalPriceCents,
        advanceCents,
        balanceCents,
        paymentSplit.cardSurchargeCents,
        paymentStatus,
        lima.isoLima,
        input.notes?.trim() || null,
        user.id
      )
    );
  } else {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO appointments (
          id, appointment_code, modality, client_name, client_phone,
          appointment_date, start_time, end_time, total_duration_minutes,
          total_price_cents, advance_amount_cents, balance_cents, card_surcharge_cents,
          payment_status, status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 'sin_pago', 'programada', ?, ?)`
      ).bind(
        appointmentId,
        code,
        input.modality,
        input.clientName.trim(),
        input.clientPhone.trim(),
        input.appointmentDate,
        input.startTime,
        overallEndTime,
        totalDuration,
        totalPriceCents,
        totalPriceCents,
        input.notes?.trim() || null,
        user.id
      )
    );
  }

  resolvedItems.forEach((item, idx) => {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO appointment_services (
          id, appointment_id, service_id, business_unit,
          category_id, category_name, subcategory_id, subcategory_name,
          service_name, service_price_cents, duration_minutes,
          specialist_id, specialist_name, commission_cents, advance_allocated_cents,
          start_time, end_time, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente')`
      ).bind(
        item.id,
        appointmentId,
        item.service.id,
        item.service.business_unit,
        item.service.category_id,
        item.service.category_name,
        item.service.subcategory_id || null,
        item.service.subcategory_name || null,
        item.service.name,
        item.service.price_cents,
        item.service.duration_minutes,
        item.specialistId,
        item.specialistName,
        item.commissionCents,
        allocatedAdvances[idx] ?? 0,
        item.startTime,
        item.endTime
      )
    );
  });

  if (paymentSplit && input.initialPayment) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO appointment_payments (
          id, appointment_id, payment_method, base_amount_cents, card_surcharge_cents,
          total_charged_cents, cash_cents, yape_cents, card_cents, payment_type,
          notes, registered_by, paid_at, paid_date, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'activo')`
      ).bind(
        newId("pay"),
        appointmentId,
        input.initialPayment.method,
        advanceCents,
        paymentSplit.cardSurchargeCents,
        paymentSplit.totalChargedCents,
        paymentSplit.cashCents,
        paymentSplit.yapeCents,
        paymentSplit.cardBaseCents,
        advanceCents >= totalPriceCents ? "completo" : "adelanto",
        "Pago inicial al registrar cita",
        user.id,
        lima.isoLima,
        lima.dateStr
      )
    );
  }

  await env.DB.batch(stmts);

  const created = await env.DB.prepare("SELECT * FROM appointments WHERE id = ?")
    .bind(appointmentId)
    .first();
  return created;
}

// ============================================================================
// 2. op_registrar_pago_cita
// ============================================================================
export async function op_registrar_pago_cita(
  env: AppEnv,
  user: SessionUser,
  input: {
    appointmentId: string;
    amountCents: number;
    method: PaymentMethod;
    cashCents?: number;
    yapeCents?: number;
    cardCents?: number;
    notes?: string;
  }
) {
  if (input.amountCents <= 0) {
    throw new Error("El monto del pago debe ser mayor a cero.");
  }

  const appt = await env.DB.prepare("SELECT * FROM appointments WHERE id = ?")
    .bind(input.appointmentId)
    .first<any>();
  if (!appt) throw new Error("Cita no encontrada.");
  if (appt.status === "cancelada") throw new Error("No se puede cobrar una cita cancelada.");

  const itemsRes = await env.DB.prepare(
    "SELECT id, service_price_cents FROM appointment_services WHERE appointment_id = ? ORDER BY created_at ASC"
  )
    .bind(input.appointmentId)
    .all<{ id: string; service_price_cents: number }>();
  const items = itemsRes.results ?? [];

  const remaining = Math.max(0, Number(appt.total_price_cents) - Number(appt.advance_amount_cents));
  if (remaining <= 0) {
    throw new Error("Esta cita ya se encuentra pagada al 100%.");
  }
  const appliedBaseCents = Math.min(remaining, Math.round(input.amountCents));

  const config = await getCachedSalonConfig(env);
  const split = buildPaymentSplit({
    method: input.method,
    baseAmountCents: appliedBaseCents,
    cashCents: input.cashCents,
    yapeCents: input.yapeCents,
    cardCents: input.cardCents,
    surchargePct: config.card_surcharge_pct,
  });

  const newAdvanceCents = Number(appt.advance_amount_cents) + appliedBaseCents;
  const newBalanceCents = Math.max(0, Number(appt.total_price_cents) - newAdvanceCents);
  const newSurchargeTotal = Number(appt.card_surcharge_cents || 0) + split.cardSurchargeCents;
  const newPaymentStatus =
    newAdvanceCents >= Number(appt.total_price_cents) ? "total" : "parcial";
  const paymentType =
    newAdvanceCents >= Number(appt.total_price_cents)
      ? Number(appt.advance_amount_cents) === 0
        ? "completo"
        : "saldo"
      : "adelanto";

  const allocated = distributeAdvanceStrictInteger(
    items.map((i) => ({ price_cents: Number(i.service_price_cents) })),
    newAdvanceCents
  );

  const lima = getLimaNow();
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO appointment_payments (
        id, appointment_id, payment_method, base_amount_cents, card_surcharge_cents,
        total_charged_cents, cash_cents, yape_cents, card_cents, payment_type,
        notes, registered_by, paid_at, paid_date, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'activo')`
    ).bind(
      newId("pay"),
      input.appointmentId,
      input.method,
      appliedBaseCents,
      split.cardSurchargeCents,
      split.totalChargedCents,
      split.cashCents,
      split.yapeCents,
      split.cardBaseCents,
      paymentType,
      input.notes?.trim() || null,
      user.id,
      lima.isoLima,
      lima.dateStr
    ),
  ];

  if (!appt.ticket_number) {
    stmts.push(
      env.DB.prepare(
        "UPDATE ticket_sequences SET current_val = current_val + 1 WHERE seq_name = 'appointment_ticket'"
      )
    );
    stmts.push(
      env.DB.prepare(
        `UPDATE appointments
         SET advance_amount_cents = ?,
             balance_cents = ?,
             card_surcharge_cents = ?,
             payment_status = ?,
             ticket_number = (SELECT printf('001-%07d', current_val) FROM ticket_sequences WHERE seq_name = 'appointment_ticket'),
             ticket_issued_at = ?,
             updated_at = datetime('now')
         WHERE id = ? AND ticket_number IS NULL`
      ).bind(
        newAdvanceCents,
        newBalanceCents,
        newSurchargeTotal,
        newPaymentStatus,
        lima.isoLima,
        input.appointmentId
      )
    );
  } else {
    stmts.push(
      env.DB.prepare(
        `UPDATE appointments
         SET advance_amount_cents = ?,
             balance_cents = ?,
             card_surcharge_cents = ?,
             payment_status = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).bind(
        newAdvanceCents,
        newBalanceCents,
        newSurchargeTotal,
        newPaymentStatus,
        input.appointmentId
      )
    );
  }

  items.forEach((item, idx) => {
    stmts.push(
      env.DB.prepare("UPDATE appointment_services SET advance_allocated_cents = ? WHERE id = ?").bind(
        allocated[idx] ?? 0,
        item.id
      )
    );
  });

  await env.DB.batch(stmts);
  return env.DB.prepare("SELECT * FROM appointments WHERE id = ?")
    .bind(input.appointmentId)
    .first();
}

// ============================================================================
// 3. op_aprobar_extorno_servicio (Exclusivo ADMIN)
// ============================================================================
export async function op_aprobar_extorno_servicio(
  env: AppEnv,
  user: SessionUser,
  input: { serviceItemId: string }
) {
  if (user.role !== "admin") {
    throw new Error("Solo la Administradora (Dueña) puede aprobar y ejecutar extornos.");
  }

  const target = await env.DB.prepare("SELECT * FROM appointment_services WHERE id = ?")
    .bind(input.serviceItemId)
    .first<any>();
  if (!target) throw new Error("El servicio solicitado no existe o ya fue eliminado.");

  const appt = await env.DB.prepare("SELECT * FROM appointments WHERE id = ?")
    .bind(target.appointment_id)
    .first<any>();
  if (!appt) throw new Error("Cita padre no encontrada.");

  const remainingRes = await env.DB.prepare(
    "SELECT * FROM appointment_services WHERE appointment_id = ? AND id != ? ORDER BY created_at ASC"
  )
    .bind(target.appointment_id, input.serviceItemId)
    .all<any>();
  const remaining = remainingRes.results ?? [];

  const newTotalPrice = remaining.reduce((acc, s) => acc + Number(s.service_price_cents), 0);
  const newDuration = remaining.reduce((acc, s) => acc + Number(s.duration_minutes), 0);
  const currentAdvance = Number(appt.advance_amount_cents);
  const retainedAdvance = Math.min(currentAdvance, newTotalPrice);
  const newBalance = Math.max(0, newTotalPrice - retainedAdvance);
  const newPaymentStatus =
    newTotalPrice > 0 && retainedAdvance >= newTotalPrice
      ? "total"
      : retainedAdvance > 0
        ? "parcial"
        : "sin_pago";

  const redistributed = distributeAdvanceStrictInteger(
    remaining.map((r) => ({ price_cents: Number(r.service_price_cents) })),
    retainedAdvance
  );

  const stmts: D1PreparedStatement[] = [
    env.DB.prepare("DELETE FROM appointment_services WHERE id = ?").bind(input.serviceItemId),
    env.DB.prepare(
      `UPDATE appointments
       SET total_price_cents = ?,
           total_duration_minutes = ?,
           advance_amount_cents = ?,
           balance_cents = ?,
           payment_status = ?,
           status = CASE WHEN ? = 0 THEN 'cancelada' ELSE status END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).bind(
      newTotalPrice,
      Math.max(15, newDuration),
      retainedAdvance,
      newBalance,
      newPaymentStatus,
      remaining.length,
      target.appointment_id
    ),
  ];

  remaining.forEach((item, idx) => {
    stmts.push(
      env.DB.prepare(
        "UPDATE appointment_services SET advance_allocated_cents = ?, deletion_requested = 0, deletion_reason = NULL WHERE id = ?"
      ).bind(redistributed[idx] ?? 0, item.id)
    );
  });

  await env.DB.batch(stmts);
  return {
    deletedServiceName: target.service_name,
    newTotalPriceCents: newTotalPrice,
    redistributedAdvanceCents: retainedAdvance,
    remainingCount: remaining.length,
  };
}

// ============================================================================
// 4. op_procesar_venta_pos
// ============================================================================
export async function op_procesar_venta_pos(
  env: AppEnv,
  user: SessionUser,
  input: {
    clientName?: string;
    discountCents?: number;
    paymentMethod: PaymentMethod;
    cashCents?: number;
    yapeCents?: number;
    cardCents?: number;
    items: Array<{
      productId: string;
      quantity: number;
      specialistId?: string | null;
    }>;
  }
) {
  if (!input.items || input.items.length === 0) {
    throw new Error("El carrito de venta está vacío.");
  }

  const config = await getCachedSalonConfig(env);
  const lima = getLimaNow();

  const prodIds = [...new Set(input.items.map((i) => i.productId))];
  const prodPlaceholders = prodIds.map(() => "?").join(",");
  const prodRes = await env.DB.prepare(
    `SELECT * FROM products WHERE id IN (${prodPlaceholders}) AND is_active = 1`
  )
    .bind(...prodIds)
    .all<ProductRecord>();

  const prodMap = new Map<string, ProductRecord>();
  for (const p of prodRes.results ?? []) prodMap.set(p.id, p);

  const specIds = [
    ...new Set(input.items.map((i) => i.specialistId).filter((v): v is string => Boolean(v))),
  ];
  const specMap = new Map<string, string>();
  if (specIds.length > 0) {
    const spPh = specIds.map(() => "?").join(",");
    const spRes = await env.DB.prepare(
      `SELECT id, full_name FROM specialists WHERE id IN (${spPh})`
    )
      .bind(...specIds)
      .all<{ id: string; full_name: string }>();
    for (const sp of spRes.results ?? []) specMap.set(sp.id, sp.full_name);
  }

  let subtotalCents = 0;
  const resolvedItems = input.items.map((item) => {
    const qty = Math.round(item.quantity);
    if (qty <= 0) throw new Error("La cantidad debe ser mayor a 0.");
    const prod = prodMap.get(item.productId);
    if (!prod) throw new Error("Producto no encontrado o inactivo.");
    if (prod.use_type === "consumo_interno") {
      throw new Error(`"${prod.name}" es de consumo interno exclusivo y no se puede vender en POS.`);
    }
    if (prod.stock < qty) {
      throw new Error(`Stock insuficiente para "${prod.name}": disponible ${prod.stock}, solicitado ${qty}.`);
    }

    const lineSubtotal = Number(prod.price_cents) * qty;
    subtotalCents += lineSubtotal;
    const specId = item.specialistId || null;
    const specName = specId ? specMap.get(specId) || null : null;
    const commissionCents = specId ? Number(prod.commission_cents || 0) * qty : 0;

    return {
      product: prod,
      quantity: qty,
      unitPriceCents: Number(prod.price_cents),
      subtotalCents: lineSubtotal,
      specialistId: specId,
      specialistName: specName,
      commissionCents,
    };
  });

  const discountCents = Math.min(subtotalCents, Math.max(0, Math.round(input.discountCents ?? 0)));
  const netTotalCents = Math.max(0, subtotalCents - discountCents);

  const split = buildPaymentSplit({
    method: input.paymentMethod,
    baseAmountCents: netTotalCents,
    cashCents: input.cashCents,
    yapeCents: input.yapeCents,
    cardCents: input.cardCents,
    surchargePct: config.card_surcharge_pct,
  });

  const saleId = newId("pos");
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      "UPDATE ticket_sequences SET current_val = current_val + 1 WHERE seq_name = 'pos_ticket'"
    ),
    env.DB.prepare(
      `INSERT INTO pos_sales (
        id, ticket_number, client_name, subtotal_cents, discount_cents, net_total_cents,
        card_surcharge_cents, total_charged_cents, payment_method,
        cash_cents, yape_cents, card_cents, registered_by, sale_date, created_at
      ) VALUES (
        ?, (SELECT printf('TK-%05d', current_val) FROM ticket_sequences WHERE seq_name = 'pos_ticket'),
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )`
    ).bind(
      saleId,
      input.clientName?.trim() || "Clienta Mostrador",
      subtotalCents,
      discountCents,
      netTotalCents,
      split.cardSurchargeCents,
      split.totalChargedCents,
      input.paymentMethod,
      split.cashCents,
      split.yapeCents,
      split.cardBaseCents,
      user.id,
      lima.dateStr,
      lima.isoLima
    ),
  ];

  for (const item of resolvedItems) {
    // El CHECK (stock >= 0) aborta toda la transacción atómica si hay concurrencia sin stock
    stmts.push(
      env.DB.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").bind(
        item.quantity,
        item.product.id
      )
    );
    stmts.push(
      env.DB.prepare(
        `INSERT INTO pos_sale_items (
          id, sale_id, product_id, product_name, quantity, unit_price_cents,
          subtotal_cents, specialist_id, specialist_name, commission_cents
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        newId("psi"),
        saleId,
        item.product.id,
        item.product.name,
        item.quantity,
        item.unitPriceCents,
        item.subtotalCents,
        item.specialistId,
        item.specialistName,
        item.commissionCents
      )
    );
    stmts.push(
      env.DB.prepare(
        `INSERT INTO inventory_movements (
          id, product_id, movement_type, quantity, specialist_id, area_destination,
          reference_code, notes, registered_by, created_at
        ) VALUES (
          ?, ?, 'VENTA', ?, ?, 'Mostrador POS',
          (SELECT ticket_number FROM pos_sales WHERE id = ?), ?, ?, ?
        )`
      ).bind(
        newId("mov"),
        item.product.id,
        item.quantity,
        item.specialistId,
        saleId,
        `Venta mostrador - ${input.clientName?.trim() || "Clienta Mostrador"}`,
        user.id,
        lima.isoLima
      )
    );
  }

  await env.DB.batch(stmts);
  return env.DB.prepare("SELECT * FROM pos_sales WHERE id = ?").bind(saleId).first();
}

// ============================================================================
// 5. op_registrar_consumo_interno
// ============================================================================
export async function op_registrar_consumo_interno(
  env: AppEnv,
  user: SessionUser,
  input: {
    productId: string;
    quantity: number;
    specialistId: string;
    areaDestination: string;
    notes?: string;
  }
) {
  const qty = Math.round(input.quantity);
  if (qty <= 0) throw new Error("La cantidad retirada debe ser mayor a cero.");
  if (!input.specialistId || !input.areaDestination.trim()) {
    throw new Error("Especialista responsable y área de destino son obligatorios.");
  }

  const prod = await env.DB.prepare("SELECT * FROM products WHERE id = ? AND is_active = 1")
    .bind(input.productId)
    .first<ProductRecord>();
  if (!prod) throw new Error("Producto o insumo no encontrado.");
  if (prod.stock < qty) {
    throw new Error(`Stock insuficiente para "${prod.name}": disponible ${prod.stock}.`);
  }

  const spec = await env.DB.prepare("SELECT full_name FROM specialists WHERE id = ?")
    .bind(input.specialistId)
    .first<{ full_name: string }>();

  const lima = getLimaNow();
  await env.DB.batch([
    env.DB.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").bind(qty, prod.id),
    env.DB.prepare(
      `INSERT INTO inventory_movements (
        id, product_id, movement_type, quantity, specialist_id, area_destination,
        notes, registered_by, created_at
      ) VALUES (?, ?, 'CONSUMO_INTERNO', ?, ?, ?, ?, ?, ?)`
    ).bind(
      newId("mov"),
      prod.id,
      qty,
      input.specialistId,
      input.areaDestination.trim(),
      `Responsable: ${spec?.full_name || input.specialistId}${input.notes?.trim() ? ` - ${input.notes.trim()}` : ""}`,
      user.id,
      lima.isoLima
    ),
  ]);

  return env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(prod.id).first<ProductRecord>();
}

// ============================================================================
// 6. op_marcar_asistencia_qr
// ============================================================================
export async function op_marcar_asistencia_qr(
  env: AppEnv,
  input: {
    qrOrSpecialistId: string;
    action: "entrada" | "pausa_inicio" | "pausa_fin" | "salida" | "emergencia";
    reason?: BreakReason | string;
    notes?: string;
  }
) {
  const spec = await env.DB.prepare(
    "SELECT * FROM specialists WHERE (qr_code = ? OR id = ?) AND is_active = 1"
  )
    .bind(input.qrOrSpecialistId.trim(), input.qrOrSpecialistId.trim())
    .first<any>();
  if (!spec) {
    throw new Error("Código QR o especialista no reconocido / inactivo.");
  }

  const [attSettings, bonusSettings] = await Promise.all([
    getCachedAttendanceSettings(env),
    getCachedBonusSettings(env),
  ]);
  const lima = getLimaNow();
  const shift = getShiftForDate(attSettings, lima.dateStr, bonusSettings);

  const existing = await env.DB.prepare(
    "SELECT * FROM attendances WHERE specialist_id = ? AND work_date = ?"
  )
    .bind(spec.id, lima.dateStr)
    .first<any>();

  if (input.action === "entrada") {
    if (existing) {
      throw new Error(`${spec.full_name} ya registró su entrada hoy a las ${existing.check_in}.`);
    }
    const punctuality = calculatePunctuality(lima.timeStr, shift.entryMinutes, shift.entryTolerance);
    const attId = newId("att");
    await env.DB.prepare(
      `INSERT INTO attendances (
        id, specialist_id, work_date, check_in, status, tardy_minutes,
        absence_minutes, owed_minutes, overtime_minutes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)`
    )
      .bind(
        attId,
        spec.id,
        lima.dateStr,
        lima.timeStr,
        punctuality.status,
        punctuality.tardyMinutes,
        lima.isoLima,
        lima.isoLima
      )
      .run();

    return {
      specialistName: spec.full_name,
      action: "entrada",
      time: lima.timeStr,
      status: punctuality.status,
      tardyMinutes: punctuality.tardyMinutes,
    };
  }

  if (!existing) {
    throw new Error(`${spec.full_name} aún no ha marcado entrada hoy.`);
  }

  if (input.action === "pausa_inicio") {
    const openBreak = await env.DB.prepare(
      "SELECT id FROM attendance_breaks WHERE attendance_id = ? AND end_time IS NULL"
    )
      .bind(existing.id)
      .first();
    if (openBreak) {
      throw new Error(`${spec.full_name} ya tiene una pausa abierta sin cerrar.`);
    }
    const reason = (input.reason as BreakReason) || "almuerzo";
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO attendance_breaks (id, attendance_id, specialist_id, reason, start_time, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(newId("brk"), existing.id, spec.id, reason, lima.timeStr, lima.isoLima),
      env.DB.prepare(
        "UPDATE attendances SET status = 'en_permiso', updated_at = ? WHERE id = ?"
      ).bind(lima.isoLima, existing.id),
    ]);
    return { specialistName: spec.full_name, action: "pausa_inicio", time: lima.timeStr, reason };
  }

  if (input.action === "pausa_fin") {
    const openBreak = await env.DB.prepare(
      "SELECT * FROM attendance_breaks WHERE attendance_id = ? AND end_time IS NULL ORDER BY created_at DESC LIMIT 1"
    )
      .bind(existing.id)
      .first<any>();
    if (!openBreak) {
      throw new Error(`${spec.full_name} no tiene ninguna pausa activa.`);
    }
    const dur = Math.max(0, timeToMinutes(lima.timeStr) - timeToMinutes(openBreak.start_time));
    const newAbsence = Number(existing.absence_minutes || 0) + dur;
    const restoredStatus = Number(existing.tardy_minutes || 0) > 0 ? "tardanza" : "presente";

    await env.DB.batch([
      env.DB.prepare(
        "UPDATE attendance_breaks SET end_time = ?, duration_minutes = ? WHERE id = ?"
      ).bind(lima.timeStr, dur, openBreak.id),
      env.DB.prepare(
        "UPDATE attendances SET absence_minutes = ?, status = ?, updated_at = ? WHERE id = ?"
      ).bind(newAbsence, restoredStatus, lima.isoLima, existing.id),
    ]);
    return {
      specialistName: spec.full_name,
      action: "pausa_fin",
      time: lima.timeStr,
      breakMinutes: dur,
      totalAbsenceMinutes: newAbsence,
    };
  }

  // Salida definitiva o salida de emergencia
  const isEmergency = input.action === "emergencia";
  if (isEmergency && !input.notes?.trim() && !input.reason?.trim()) {
    throw new Error("Debes especificar el motivo de la salida de emergencia.");
  }

  // Si tenía una pausa abierta al momento de salir, cerrarla automáticamente
  const openBreak = await env.DB.prepare(
    "SELECT * FROM attendance_breaks WHERE attendance_id = ? AND end_time IS NULL LIMIT 1"
  )
    .bind(existing.id)
    .first<any>();

  let finalAbsence = Number(existing.absence_minutes || 0);
  const stmts: D1PreparedStatement[] = [];
  if (openBreak) {
    const dur = Math.max(0, timeToMinutes(lima.timeStr) - timeToMinutes(openBreak.start_time));
    finalAbsence += dur;
    stmts.push(
      env.DB.prepare(
        "UPDATE attendance_breaks SET end_time = ?, duration_minutes = ? WHERE id = ?"
      ).bind(lima.timeStr, dur, openBreak.id)
    );
  }

  const metrics = calculateShiftMetrics({
    checkInTime: existing.check_in,
    checkOutTime: lima.timeStr,
    absenceMinutes: finalAbsence,
    officialShiftMinutes: shift.officialShiftMinutes,
    overtimeStartMinutes: shift.overtimeStartMinutes,
  });

  const finalStatus = isEmergency
    ? "salida_emergencia"
    : Number(existing.tardy_minutes || 0) > 0
      ? "tardanza"
      : "presente";

  stmts.push(
    env.DB.prepare(
      `UPDATE attendances
       SET check_out = ?,
           absence_minutes = ?,
           owed_minutes = ?,
           overtime_minutes = ?,
           status = ?,
           exit_type = ?,
           exit_reason = ?,
           updated_at = ?
       WHERE id = ?`
    ).bind(
      lima.timeStr,
      finalAbsence,
      metrics.owedMinutes,
      metrics.overtimeMinutes,
      finalStatus,
      isEmergency ? "emergencia" : "definitiva",
      isEmergency ? (input.notes || input.reason || "").trim() : null,
      lima.isoLima,
      existing.id
    )
  );

  await env.DB.batch(stmts);
  return {
    specialistName: spec.full_name,
    action: input.action,
    time: lima.timeStr,
    ...metrics,
  };
}

// ============================================================================
// 7. op_dashboard_consolidado
// ============================================================================
export async function op_dashboard_consolidado(
  env: AppEnv,
  params?: { period?: PeriodType; refDate?: string; endDate?: string }
): Promise<DashboardSummary> {
  const dateRange = resolvePeriodRange(
    params?.period ?? "diario",
    params?.refDate,
    params?.endDate
  );
  const { startDate, endDate } = dateRange;

  const [
    apptKpiRes,
    payBreakdownRes,
    unitServicesRes,
    posKpiRes,
    expensesRes,
    serviceRankingRes,
    posRankingRes,
    specialistsRes,
    lowStockRes,
    delServicesRes,
    delExpensesRes,
  ] = await env.DB.batch([
    // 1. KPIs de citas en rango
    env.DB.prepare(
      `SELECT
         COUNT(*) AS total_citas,
         COUNT(*) FILTER (WHERE payment_status IN ('parcial','total') OR advance_amount_cents > 0) AS confirmadas,
         COALESCE(SUM(balance_cents), 0) AS saldo_pendiente
       FROM appointments
       WHERE status != 'cancelada' AND appointment_date BETWEEN ? AND ?`
    ).bind(startDate, endDate),

    // 2. Desglose de pagos de citas por método (fecha real de cobro)
    env.DB.prepare(
      `SELECT
         COALESCE(SUM(cash_cents), 0) AS cash_cents,
         COALESCE(SUM(yape_cents), 0) AS yape_cents,
         COALESCE(SUM(card_cents), 0) AS card_base_cents,
         COALESCE(SUM(card_surcharge_cents), 0) AS card_surcharge_cents,
         COUNT(*) FILTER (WHERE payment_method = 'mixto') AS mixto_count
       FROM appointment_payments
       WHERE status = 'activo' AND paid_date BETWEEN ? AND ?`
    ).bind(startDate, endDate),

    // 3. Producción por unidad / categoría / subcategoría (sobre ítems con recaudación efectiva)
    env.DB.prepare(
      `SELECT
         aps.business_unit,
         aps.category_name,
         COALESCE(aps.subcategory_name, 'General') AS subcategory_name,
         COUNT(*) AS srv_count,
         COALESCE(SUM(
           CASE
             WHEN a.payment_status = 'total' THEN aps.service_price_cents
             ELSE aps.advance_allocated_cents
           END
         ), 0) AS collected_cents
       FROM appointment_services aps
       JOIN appointments a ON a.id = aps.appointment_id
       WHERE a.status != 'cancelada'
         AND a.appointment_date BETWEEN ? AND ?
         AND (a.payment_status IN ('parcial','total') OR a.advance_amount_cents > 0)
       GROUP BY aps.business_unit, aps.category_name, COALESCE(aps.subcategory_name, 'General')`
    ).bind(startDate, endDate),

    // 4. Ventas POS en rango
    env.DB.prepare(
      `SELECT
         COUNT(*) AS sales_count,
         COALESCE(SUM(net_total_cents), 0) AS net_total_cents,
         COALESCE(SUM(cash_cents), 0) AS cash_cents,
         COALESCE(SUM(yape_cents), 0) AS yape_cents,
         COALESCE(SUM(card_cents), 0) AS card_base_cents,
         COALESCE(SUM(card_surcharge_cents), 0) AS card_surcharge_cents,
         COUNT(*) FILTER (WHERE payment_method = 'mixto') AS mixto_count
       FROM pos_sales
       WHERE sale_date BETWEEN ? AND ?`
    ).bind(startDate, endDate),

    // 5. Egresos activos en rango
    env.DB.prepare(
      `SELECT COUNT(*) AS exp_count, COALESCE(SUM(amount_cents), 0) AS exp_total_cents
       FROM expenses
       WHERE status = 'ACTIVO' AND expense_date BETWEEN ? AND ?`
    ).bind(startDate, endDate),

    // 6. Ranking de servicios por especialista
    env.DB.prepare(
      `SELECT
         aps.specialist_id,
         COUNT(*) AS srv_count,
         COALESCE(SUM(
           CASE
             WHEN a.payment_status = 'total' THEN aps.service_price_cents
             ELSE aps.advance_allocated_cents
           END
         ), 0) AS revenue_cents,
         COALESCE(SUM(
           CASE
             WHEN aps.business_unit = 'salon_spa' AND (a.payment_status = 'total' OR a.advance_amount_cents > 0)
               THEN aps.commission_cents
             ELSE 0
           END
         ), 0) AS commission_cents
       FROM appointment_services aps
       JOIN appointments a ON a.id = aps.appointment_id
       WHERE a.status != 'cancelada'
         AND a.appointment_date BETWEEN ? AND ?
         AND aps.specialist_id IS NOT NULL
         AND (a.payment_status IN ('parcial','total') OR a.advance_amount_cents > 0)
       GROUP BY aps.specialist_id`
    ).bind(startDate, endDate),

    // 7. Ranking POS por especialista
    env.DB.prepare(
      `SELECT
         psi.specialist_id,
         COALESCE(SUM(psi.quantity), 0) AS units_sold,
         COALESCE(SUM(psi.subtotal_cents), 0) AS revenue_cents,
         COALESCE(SUM(psi.commission_cents), 0) AS commission_cents
       FROM pos_sale_items psi
       JOIN pos_sales ps ON ps.id = psi.sale_id
       WHERE ps.sale_date BETWEEN ? AND ? AND psi.specialist_id IS NOT NULL
       GROUP BY psi.specialist_id`
    ).bind(startDate, endDate),

    // 8. Especialistas activas
    env.DB.prepare(
      "SELECT id, full_name, specialty FROM specialists WHERE is_active = 1 ORDER BY rotation_order ASC"
    ),

    // 9. Alertas: productos en lista de compras (Anti-Olvido)
    env.DB.prepare(
      "SELECT * FROM products WHERE is_active = 1 AND in_shopping_list = 1 ORDER BY stock ASC, name ASC"
    ),

    // 10. Alertas: solicitudes de eliminación de servicio
    env.DB.prepare(
      `SELECT aps.*, a.appointment_code, a.client_name
       FROM appointment_services aps
       JOIN appointments a ON a.id = aps.appointment_id
       WHERE aps.deletion_requested = 1
       ORDER BY aps.created_at DESC`
    ),

    // 11. Alertas: solicitudes de anulación de gasto
    env.DB.prepare(
      `SELECT id, expense_date, category, description, amount_cents, deletion_request_reason
       FROM expenses
       WHERE deletion_requested = 1 AND status = 'ACTIVO'
       ORDER BY created_at DESC`
    ),
  ]);

  const apptKpi = (apptKpiRes.results?.[0] as any) || {};
  const payB = (payBreakdownRes.results?.[0] as any) || {};
  const posK = (posKpiRes.results?.[0] as any) || {};
  const expK = (expensesRes.results?.[0] as any) || {};

  // Separación contable estricta: Salón & Spa vs Micropigmentación
  const salonCategoriesOrder = ["Pestañas", "Limpieza Facial", "Depilación", "Uñas", "Cabellos"];
  const salonCatMap = new Map<string, { servicesCount: number; collectedCents: number }>();
  for (const name of salonCategoriesOrder) {
    salonCatMap.set(name, { servicesCount: 0, collectedCents: 0 });
  }

  const microSubsOrder = [
    "Micropigmentación de Cejas",
    "Micropigmentación de Labios",
    "Micropigmentación de Ojos",
  ];
  const microSubMap = new Map<string, { servicesCount: number; collectedCents: number }>();
  for (const name of microSubsOrder) {
    microSubMap.set(name, { servicesCount: 0, collectedCents: 0 });
  }

  let salonServicesCents = 0;
  let microIncomeCents = 0;

  for (const row of (unitServicesRes.results ?? []) as any[]) {
    const cnt = Number(row.srv_count || 0);
    const col = Number(row.collected_cents || 0);
    if (row.business_unit === "micropigmentacion") {
      microIncomeCents += col;
      const prev = microSubMap.get(row.subcategory_name) ?? { servicesCount: 0, collectedCents: 0 };
      microSubMap.set(row.subcategory_name, {
        servicesCount: prev.servicesCount + cnt,
        collectedCents: prev.collectedCents + col,
      });
    } else {
      salonServicesCents += col;
      const prev = salonCatMap.get(row.category_name) ?? { servicesCount: 0, collectedCents: 0 };
      salonCatMap.set(row.category_name, {
        servicesCount: prev.servicesCount + cnt,
        collectedCents: prev.collectedCents + col,
      });
    }
  }

  const posIncomeCents = Number(posK.net_total_cents || 0);
  const salonSpaIncomeCents = salonServicesCents + posIncomeCents;
  const totalIncomeCents = salonSpaIncomeCents + microIncomeCents;
  const expensesTotalCents = Number(expK.exp_total_cents || 0);
  const netProfitCents = totalIncomeCents - expensesTotalCents;

  const tarjetaBaseCents = Number(payB.card_base_cents || 0) + Number(posK.card_base_cents || 0);
  const tarjetaSurchargeCents =
    Number(payB.card_surcharge_cents || 0) + Number(posK.card_surcharge_cents || 0);

  // Ranking por especialista
  const srvRankMap = new Map<string, any>();
  for (const r of (serviceRankingRes.results ?? []) as any[]) {
    srvRankMap.set(r.specialist_id, r);
  }
  const posRankMap = new Map<string, any>();
  for (const r of (posRankingRes.results ?? []) as any[]) {
    posRankMap.set(r.specialist_id, r);
  }

  const specialistRanking = ((specialistsRes.results ?? []) as any[])
    .map((sp) => {
      const sr = srvRankMap.get(sp.id) || {};
      const pr = posRankMap.get(sp.id) || {};
      const srvComm = Number(sr.commission_cents || 0);
      const posComm = Number(pr.commission_cents || 0);
      return {
        specialistId: sp.id,
        fullName: sp.full_name,
        specialty: sp.specialty,
        servicesCount: Number(sr.srv_count || 0),
        servicesRevenueCents: Number(sr.revenue_cents || 0),
        servicesCommissionCents: srvComm,
        posUnitsSold: Number(pr.units_sold || 0),
        posRevenueCents: Number(pr.revenue_cents || 0),
        posCommissionCents: posComm,
        totalCommissionCents: srvComm + posComm,
      };
    })
    .sort(
      (a, b) =>
        b.servicesRevenueCents + b.posRevenueCents - (a.servicesRevenueCents + a.posRevenueCents)
    );

  return {
    dateRange,
    kpis: {
      appointmentsCount: Number(apptKpi.total_citas || 0),
      confirmedAppointmentsCount: Number(apptKpi.confirmadas || 0),
      posSalesCount: Number(posK.sales_count || 0),
      totalIncomeCents,
      salonSpaIncomeCents,
      micropigmentationIncomeCents: microIncomeCents,
      posIncomeCents,
      expensesTotalCents,
      expensesCount: Number(expK.exp_count || 0),
      netProfitCents,
      cardSurchargeTotalCents: tarjetaSurchargeCents,
      pendingBalanceCents: Number(apptKpi.saldo_pendiente || 0),
    },
    paymentBreakdown: {
      efectivoCents: Number(payB.cash_cents || 0) + Number(posK.cash_cents || 0),
      yapeCents: Number(payB.yape_cents || 0) + Number(posK.yape_cents || 0),
      tarjetaBaseCents,
      tarjetaSurchargeCents,
      tarjetaTotalCents: tarjetaBaseCents + tarjetaSurchargeCents,
      mixtoCount: Number(payB.mixto_count || 0) + Number(posK.mixto_count || 0),
    },
    salonSpaByCategory: Array.from(salonCatMap.entries()).map(([categoryName, v]) => ({
      categoryName,
      ...v,
    })),
    micropigmentationBySubcategory: Array.from(microSubMap.entries()).map(
      ([subcategoryName, v]) => ({
        subcategoryName,
        ...v,
      })
    ),
    specialistRanking,
    alerts: {
      lowStockProducts: (lowStockRes.results ?? []) as unknown as ProductRecord[],
      serviceDeletionRequests: (delServicesRes.results ?? []) as any[],
      expenseDeletionRequests: (delExpensesRes.results ?? []) as any[],
    },
  };
}
