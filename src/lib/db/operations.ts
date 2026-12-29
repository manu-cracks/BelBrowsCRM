import type { AppEnv } from "../cloudflare";
import { AppError } from "../http-error";
import {
  calculateCardSurchargeCents,
  calculateServiceCommissionCents,
  distributeAdvanceStrictInteger,
  isWholeSolesCents,
} from "../finance-math";
import {
  getCachedAttendanceSettings,
  getCachedBonusSettings,
} from "../kv-cache";
import {
  calculatePunctuality,
  calculateShiftMetrics,
  getLimaNow,
  getShiftForDate,
  isValidIsoDate,
  isValidTimeHHMM,
  minutesToTime,
  resolvePeriodRange,
  timeToMinutes,
} from "../lima-time";
import { isAdminRole } from "../types";
import type {
  AppointmentModality,
  BreakReason,
  DashboardSummary,
  PaymentMethod,
  PeriodType,
  ProductRecord,
  SalonConfig,
  SessionUser,
} from "../types";

const ALLOWED_PAYMENT_METHODS = new Set<PaymentMethod>(["efectivo", "yape", "tarjeta", "mixto"]);
const ALLOWED_MODALITIES = new Set<AppointmentModality>(["cita_whatsapp", "sin_cita"]);

/** Lectura directa de D1 para operaciones financieras críticas (evita consistencia eventual de KV). */
async function getFreshSalonConfig(env: AppEnv): Promise<SalonConfig> {
  const row = await env.DB.prepare("SELECT * FROM salon_config WHERE id = 1").first<SalonConfig>();
  return (
    row ?? {
      id: 1,
      business_name: "Bell Pro System",
      reference_advance_cents: 1000,
      card_surcharge_pct: 3.0,
      updated_at: new Date().toISOString(),
    }
  );
}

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
  const { method, baseAmountCents } = params;
  if (!ALLOWED_PAYMENT_METHODS.has(method)) {
    throw new AppError(
      "Método de pago no habilitado. Usa Efectivo, Yape, Tarjeta o Mixto.",
      400
    );
  }

  if (!isWholeSolesCents(baseAmountCents)) {
    throw new AppError(
      "Los montos base deben ingresarse en Soles enteros exactos, sin decimales.",
      400
    );
  }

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
    if (!isWholeSolesCents(cash) || !isWholeSolesCents(yape) || !isWholeSolesCents(cardBase)) {
      throw new AppError(
        "En pago mixto, Efectivo, Yape y Tarjeta deben ser números enteros en Soles, sin decimales.",
        400
      );
    }
    if (cash + yape + cardBase !== baseAmountCents) {
      throw new AppError(
        "En pago mixto, la suma de Efectivo + Yape + Tarjeta debe igualar exactamente el monto base a cobrar.",
        400
      );
    }
  }

  const cardSurchargeCents =
    cardBase > 0 ? calculateCardSurchargeCents(cardBase, params.surchargePct) : 0;

  return {
    cashCents: cash,
    yapeCents: yape,
    cardBaseCents: cardBase,
    cardSurchargeCents,
    totalChargedCents: baseAmountCents + cardSurchargeCents,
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
  const clientName = String(input.clientName || "").trim().slice(0, 120);
  const clientPhone = String(input.clientPhone || "").trim().slice(0, 30);
  if (!clientName || !clientPhone) {
    throw new AppError("Nombre completo y celular de la clienta son obligatorios.", 400);
  }
  if (!ALLOWED_MODALITIES.has(input.modality)) {
    throw new AppError("Modalidad de cita inválida.", 400);
  }
  if (!isValidIsoDate(String(input.appointmentDate || ""))) {
    throw new AppError("Fecha de cita inválida (usa formato YYYY-MM-DD).", 400);
  }
  if (!isValidTimeHHMM(String(input.startTime || ""))) {
    throw new AppError("Hora de inicio inválida (usa formato HH:MM).", 400);
  }
  if (!Array.isArray(input.services) || input.services.length === 0 || input.services.length > 20) {
    throw new AppError("Debes seleccionar entre 1 y 20 servicios para la cita.", 400);
  }

  const config = await getFreshSalonConfig(env);
  const attendanceSettings = await getCachedAttendanceSettings(env);
  const lima = getLimaNow();

  // Validar que la fecha de la cita no sea un domingo deshabilitado
  const targetShift = getShiftForDate(attendanceSettings, input.appointmentDate);
  if (targetShift.isClosed) {
    throw new AppError(
      "Los domingos están deshabilitados actualmente en la configuración del salón. Elige otro día o habilita el horario de domingo en Catálogos y Config.",
      400
    );
  }

  // Control 24h por rol: Recepcionista solo puede agendar dentro del horario laboral; Admin/Superadmin 24 horas
  if (!isAdminRole(user.role) && process.env.NODE_ENV !== "test") {
    const todayShift = getShiftForDate(attendanceSettings, lima.dateStr);
    if (
      todayShift.isClosed ||
      lima.totalMinutes < todayShift.entryMinutes ||
      lima.totalMinutes > todayShift.exitMinutes
    ) {
      throw new AppError(
        todayShift.isClosed
          ? "Hoy el salón permanece cerrado (Domingo deshabilitado). Solo la Administradora puede agendar citas las 24 horas."
          : `Fuera del horario laboral (${todayShift.entryTime}–${todayShift.exitTime}). Solo la Administradora puede agendar citas las 24 horas.`,
        403
      );
    }
  }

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
    throw new AppError(`${name} tiene permiso/bloqueo programado en esa fecha (${b.reason}).`, 409);
  }

  let cursorMin = timeToMinutes(input.startTime);
  let totalPriceCents = 0;
  let totalDuration = 0;

  const resolvedItems = input.services.map((item) => {
    const srv = serviceMap.get(item.serviceId);
    if (!srv) throw new AppError(`Servicio inválido o inactivo: ${item.serviceId}`, 400);
    const specName = specMap.get(item.specialistId);
    if (!specName) throw new AppError(`Especialista inválido o inactivo: ${item.specialistId}`, 400);

    if (item.startTime && !isValidTimeHHMM(item.startTime)) {
      throw new AppError(`Hora de servicio inválida: ${item.startTime}`, 400);
    }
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
      startMin,
      endMin,
      startTime: minutesToTime(startMin),
      endTime: minutesToTime(endMin),
      commissionCents,
    };
  });

  // Validar que dos servicios dentro de la MISMA cita no solapen a la misma especialista (QA-05)
  for (let i = 0; i < resolvedItems.length; i++) {
    for (let j = i + 1; j < resolvedItems.length; j++) {
      const a = resolvedItems[i];
      const b = resolvedItems[j];
      if (a.specialistId === b.specialistId && a.startMin < b.endMin && a.endMin > b.startMin) {
        throw new AppError(
          `${a.specialistName} tiene dos servicios solapados en esta misma cita (${a.startTime}-${a.endTime} y ${b.startTime}-${b.endTime}).`,
          409,
          "SPECIALIST_OVERLAP"
        );
      }
    }
  }

  // Validar en servidor que ninguna especialista tenga citas solapadas en la fecha/hora
  const existingSlotsRes = await env.DB.prepare(
    `SELECT aps.specialist_id, aps.start_time, aps.end_time
     FROM appointment_services aps
     JOIN appointments a ON a.id = aps.appointment_id
     WHERE a.appointment_date = ?
       AND a.status NOT IN ('cancelada', 'completada')
       AND aps.deleted_at IS NULL
       AND aps.status != 'completada'
       AND aps.released_at IS NULL
       AND aps.specialist_id IN (${specPlaceholders})`
  )
    .bind(input.appointmentDate, ...specIds)
    .all<{ specialist_id: string; start_time: string; end_time: string }>();

  for (const item of resolvedItems) {
    const conflict = (existingSlotsRes.results ?? []).find((ex) => {
      if (ex.specialist_id !== item.specialistId) return false;
      const exStart = timeToMinutes(ex.start_time);
      const exEnd = timeToMinutes(ex.end_time);
      return item.startMin < exEnd && item.endMin > exStart;
    });
    if (conflict) {
      throw new AppError(
        `${item.specialistName} ya tiene una atención programada entre ${conflict.start_time} y ${conflict.end_time}.`,
        409,
        "SPECIALIST_OVERLAP"
      );
    }
  }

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
  const code = `BP-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;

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
        clientName,
        clientPhone,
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
        input.notes ? String(input.notes).trim().slice(0, 500) : null,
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
        clientName,
        clientPhone,
        input.appointmentDate,
        input.startTime,
        overallEndTime,
        totalDuration,
        totalPriceCents,
        totalPriceCents,
        input.notes ? String(input.notes).trim().slice(0, 500) : null,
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
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0) {
    throw new AppError("El monto del pago debe ser mayor a cero.", 400);
  }

  const appt = await env.DB.prepare("SELECT * FROM appointments WHERE id = ?")
    .bind(input.appointmentId)
    .first<any>();
  if (!appt) throw new AppError("Cita no encontrada.", 404);
  if (appt.status === "cancelada") throw new AppError("No se puede cobrar una cita cancelada.", 409);

  const itemsRes = await env.DB.prepare(
    "SELECT id, service_price_cents FROM appointment_services WHERE appointment_id = ? AND deleted_at IS NULL ORDER BY created_at ASC"
  )
    .bind(input.appointmentId)
    .all<{ id: string; service_price_cents: number }>();
  const items = itemsRes.results ?? [];

  const prevAdvanceCents = Number(appt.advance_amount_cents);
  const remaining = Math.max(0, Number(appt.total_price_cents) - prevAdvanceCents);
  if (remaining <= 0) {
    throw new AppError("Esta cita ya se encuentra pagada al 100%.", 409);
  }
  const appliedBaseCents = Math.min(remaining, Math.round(input.amountCents));

  const config = await getFreshSalonConfig(env);
  const split = buildPaymentSplit({
    method: input.method,
    baseAmountCents: appliedBaseCents,
    cashCents: input.cashCents,
    yapeCents: input.yapeCents,
    cardCents: input.cardCents,
    surchargePct: config.card_surcharge_pct,
  });

  const newAdvanceCents = prevAdvanceCents + appliedBaseCents;
  const newBalanceCents = Math.max(0, Number(appt.total_price_cents) - newAdvanceCents);
  const newSurchargeTotal = Number(appt.card_surcharge_cents || 0) + split.cardSurchargeCents;
  const newPaymentStatus =
    newAdvanceCents >= Number(appt.total_price_cents) ? "total" : "parcial";
  let paymentType: "completo" | "saldo" | "adelanto" = "adelanto";
  if (newAdvanceCents >= Number(appt.total_price_cents)) {
    paymentType = prevAdvanceCents === 0 ? "completo" : "saldo";
  }

  const allocated = distributeAdvanceStrictInteger(
    items.map((i) => ({ price_cents: Number(i.service_price_cents) })),
    newAdvanceCents
  );

  const lima = getLimaNow();
  const stmts: D1PreparedStatement[] = [];
  let updateApptIdx = 0;

  if (!appt.ticket_number) {
    stmts.push(
      env.DB.prepare(
        "UPDATE ticket_sequences SET current_val = current_val + 1 WHERE seq_name = 'appointment_ticket'"
      )
    );
    updateApptIdx = 1;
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
         WHERE id = ? AND ticket_number IS NULL AND advance_amount_cents = ? AND status != 'cancelada'`
      ).bind(
        newAdvanceCents,
        newBalanceCents,
        newSurchargeTotal,
        newPaymentStatus,
        lima.isoLima,
        input.appointmentId,
        prevAdvanceCents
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
         WHERE id = ? AND advance_amount_cents = ? AND status != 'cancelada'`
      ).bind(
        newAdvanceCents,
        newBalanceCents,
        newSurchargeTotal,
        newPaymentStatus,
        input.appointmentId,
        prevAdvanceCents
      )
    );
  }

  // Solo inserta el pago si el UPDATE optimista de appointments afectó exactamente 1 fila
  stmts.push(
    env.DB.prepare(
      `INSERT INTO appointment_payments (
        id, appointment_id, payment_method, base_amount_cents, card_surcharge_cents,
        total_charged_cents, cash_cents, yape_cents, card_cents, payment_type,
        notes, registered_by, paid_at, paid_date, status
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'activo'
      WHERE (SELECT changes()) = 1`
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
    )
  );

  items.forEach((item, idx) => {
    stmts.push(
      env.DB.prepare(
        "UPDATE appointment_services SET advance_allocated_cents = ? WHERE id = ? AND (SELECT changes()) > 0"
      ).bind(allocated[idx] ?? 0, item.id)
    );
  });

  const batchResults = await env.DB.batch(stmts);
  if ((batchResults[updateApptIdx]?.meta?.changes ?? 0) === 0) {
    throw new AppError(
      "Se detectó un pago simultáneo sobre esta cita. Recarga los datos antes de reintentar.",
      409,
      "CONCURRENT_PAYMENT"
    );
  }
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
  input: { serviceItemId: string; appointmentId?: string }
) {
  if (!isAdminRole(user.role)) {
    throw new AppError("Solo la Administradora (Dueña) puede aprobar y ejecutar extornos.", 403);
  }

  const target = await env.DB.prepare(
    "SELECT * FROM appointment_services WHERE id = ? AND deleted_at IS NULL"
  )
    .bind(input.serviceItemId)
    .first<any>();
  if (!target) throw new AppError("El servicio solicitado no existe o ya fue eliminado.", 404);
  if (input.appointmentId && target.appointment_id !== input.appointmentId) {
    throw new AppError("El servicio no pertenece a la cita indicada.", 400);
  }

  const appt = await env.DB.prepare("SELECT * FROM appointments WHERE id = ?")
    .bind(target.appointment_id)
    .first<any>();
  if (!appt) throw new AppError("Cita padre no encontrada.", 404);

  const remainingRes = await env.DB.prepare(
    "SELECT * FROM appointment_services WHERE appointment_id = ? AND id != ? AND deleted_at IS NULL ORDER BY created_at ASC"
  )
    .bind(target.appointment_id, input.serviceItemId)
    .all<any>();
  const remaining = remainingRes.results ?? [];

  const newTotalPrice = remaining.reduce((acc, s) => acc + Number(s.service_price_cents), 0);
  const newDuration = remaining.reduce((acc, s) => acc + Number(s.duration_minutes), 0);
  const currentAdvance = Number(appt.advance_amount_cents);
  const retainedAdvance = Math.min(currentAdvance, newTotalPrice);
  const refundCents = Math.max(0, currentAdvance - retainedAdvance);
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

  const lima = getLimaNow();
  const stmts: D1PreparedStatement[] = [
    // Borrado lógico para conservar trazabilidad contable
    env.DB.prepare(
      "UPDATE appointment_services SET deleted_at = ?, deletion_requested = 0 WHERE id = ?"
    ).bind(lima.isoLima, input.serviceItemId),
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

  // Si el adelanto excede el nuevo total, registrar extorno respetando el método real pagado (QA-02)
  if (refundCents > 0) {
    const paidByMethod = await env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -cash_cents ELSE cash_cents END), 0) AS net_cash,
         COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -yape_cents ELSE yape_cents END), 0) AS net_yape,
         COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -card_cents ELSE card_cents END), 0) AS net_card
       FROM appointment_payments
       WHERE appointment_id = ? AND status = 'activo'`
    )
      .bind(target.appointment_id)
      .first<{ net_cash: number; net_yape: number; net_card: number }>();

    let remainingRefund = refundCents;
    const availYape = Math.max(0, Number(paidByMethod?.net_yape || 0));
    const availCash = Math.max(0, Number(paidByMethod?.net_cash || 0));
    const availCard = Math.max(0, Number(paidByMethod?.net_card || 0));

    const refundYape = Math.min(remainingRefund, availYape);
    remainingRefund -= refundYape;
    const refundCash = Math.min(remainingRefund, availCash);
    remainingRefund -= refundCash;
    const refundCard = Math.min(remainingRefund, availCard);
    remainingRefund -= refundCard;
    // Residuo de seguridad (si hubiera desajuste heredado) va a efectivo
    const finalRefundCash = refundCash + remainingRefund;

    const usedMethods =
      (finalRefundCash > 0 ? 1 : 0) + (refundYape > 0 ? 1 : 0) + (refundCard > 0 ? 1 : 0);
    const refundMethod: PaymentMethod =
      usedMethods > 1
        ? "mixto"
        : refundYape > 0
          ? "yape"
          : refundCard > 0
            ? "tarjeta"
            : "efectivo";

    stmts.push(
      env.DB.prepare(
        `INSERT INTO appointment_payments (
          id, appointment_id, payment_method, base_amount_cents, card_surcharge_cents,
          total_charged_cents, cash_cents, yape_cents, card_cents, payment_type,
          notes, registered_by, paid_at, paid_date, status
        ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 'extorno', ?, ?, ?, ?, 'activo')`
      ).bind(
        newId("pay"),
        target.appointment_id,
        refundMethod,
        refundCents,
        refundCents,
        finalRefundCash,
        refundYape,
        refundCard,
        `Extorno automático por eliminación de servicio: ${target.service_name}`,
        user.id,
        lima.isoLima,
        lima.dateStr
      )
    );
  }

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
    refundCents,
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
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 50) {
    throw new AppError("El carrito de venta está vacío o excede el límite permitido.", 400);
  }

  const config = await getFreshSalonConfig(env);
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

  // Acumular cantidad total por producto para evitar bypass con líneas duplicadas (QA-06)
  const totalQtyByProduct = new Map<string, number>();
  for (const item of input.items) {
    const qty = Math.round(item.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new AppError("La cantidad debe ser mayor a 0.", 400);
    }
    totalQtyByProduct.set(item.productId, (totalQtyByProduct.get(item.productId) ?? 0) + qty);
  }

  for (const [productId, totalQty] of totalQtyByProduct.entries()) {
    const prod = prodMap.get(productId);
    if (!prod) throw new AppError("Producto no encontrado o inactivo.", 404);
    if (prod.use_type === "consumo_interno") {
      throw new AppError(
        `"${prod.name}" es de consumo interno exclusivo y no se puede vender en POS.`,
        400
      );
    }
    if (prod.stock < totalQty) {
      throw new AppError(
        `Stock insuficiente para "${prod.name}": disponible ${prod.stock}, solicitado ${totalQty}.`,
        400
      );
    }
  }

  let subtotalCents = 0;
  const resolvedItems = input.items.map((item) => {
    const qty = Math.round(item.quantity);
    const prod = prodMap.get(item.productId)!;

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

  const rawDiscount = Math.max(0, Math.round(Number(input.discountCents ?? 0)));
  if (!isWholeSolesCents(rawDiscount)) {
    throw new AppError("El descuento debe ser un número entero en Soles, sin decimales.", 400);
  }
  if (!isAdminRole(user.role) && rawDiscount > Math.round(subtotalCents * 0.2)) {
    throw new AppError(
      "Descuentos mayores al 20% requieren autorización de la Administradora.",
      403
    );
  }
  const discountCents = Math.min(subtotalCents, rawDiscount);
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
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new AppError("La cantidad retirada debe ser mayor a cero.", 400);
  }
  if (!input.specialistId || !input.areaDestination.trim()) {
    throw new AppError("Especialista responsable y área de destino son obligatorios.", 400);
  }

  const prod = await env.DB.prepare("SELECT * FROM products WHERE id = ? AND is_active = 1")
    .bind(input.productId)
    .first<ProductRecord>();
  if (!prod) throw new AppError("Producto o insumo no encontrado.", 404);
  if (prod.stock < qty) {
    throw new AppError(`Stock insuficiente para "${prod.name}": disponible ${prod.stock}.`, 400);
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
    action: "auto" | "entrada" | "pausa_inicio" | "pausa_fin" | "salida" | "emergencia";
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
    throw new AppError("Código QR o especialista no reconocido / inactivo.", 404);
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

  // Auto-detección híbrida (Estado actual del día + Hora de Lima)
  let resolvedAction: "entrada" | "pausa_inicio" | "pausa_fin" | "salida" | "emergencia" =
    input.action === "auto" ? "entrada" : input.action;
  let resolvedReason: BreakReason | string | undefined = input.reason;
  const autoDetected = input.action === "auto";

  if (input.action === "auto") {
    if (!existing) {
      resolvedAction = "entrada";
    } else if (existing.check_out) {
      throw new AppError(
        `${spec.full_name} ya completó su jornada hoy (${existing.check_in} — ${existing.check_out}).`,
        409
      );
    } else {
      const openBreak = await env.DB.prepare(
        "SELECT id FROM attendance_breaks WHERE attendance_id = ? AND end_time IS NULL LIMIT 1"
      )
        .bind(existing.id)
        .first();
      if (openBreak) {
        resolvedAction = "pausa_fin";
      } else {
        const anyBreakToday = await env.DB.prepare(
          "SELECT id FROM attendance_breaks WHERE attendance_id = ? LIMIT 1"
        )
          .bind(existing.id)
          .first();
        // Franja habitual de almuerzo: 12:00 (720) a 15:30 (930), si aún no tomó pausa y falta >60m para salida
        const isLunchWindow =
          lima.totalMinutes >= 720 &&
          lima.totalMinutes <= 930 &&
          lima.totalMinutes < shift.exitMinutes - 60;
        if (!anyBreakToday && isLunchWindow) {
          resolvedAction = "pausa_inicio";
          resolvedReason = "almuerzo";
        } else {
          resolvedAction = "salida";
        }
      }
    }
  }

  if (resolvedAction === "entrada") {
    if (existing) {
      throw new AppError(
        `${spec.full_name} ya registró su entrada hoy a las ${existing.check_in}.`,
        409
      );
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
      autoDetected,
      time: lima.timeStr,
      status: punctuality.status,
      tardyMinutes: punctuality.tardyMinutes,
    };
  }

  if (!existing) {
    throw new AppError(`${spec.full_name} aún no ha marcado entrada hoy.`, 400);
  }
  if (existing.check_out) {
    throw new AppError(
      `${spec.full_name} ya registró su salida hoy a las ${existing.check_out}.`,
      409
    );
  }

  if (resolvedAction === "pausa_inicio") {
    const openBreak = await env.DB.prepare(
      "SELECT id FROM attendance_breaks WHERE attendance_id = ? AND end_time IS NULL"
    )
      .bind(existing.id)
      .first();
    if (openBreak) {
      throw new AppError(`${spec.full_name} ya tiene una pausa abierta sin cerrar.`, 409);
    }
    const reason = (resolvedReason as BreakReason) || "almuerzo";
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO attendance_breaks (id, attendance_id, specialist_id, reason, start_time, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(newId("brk"), existing.id, spec.id, reason, lima.timeStr, lima.isoLima),
      env.DB.prepare(
        "UPDATE attendances SET status = 'en_permiso', updated_at = ? WHERE id = ?"
      ).bind(lima.isoLima, existing.id),
    ]);
    return {
      specialistName: spec.full_name,
      action: "pausa_inicio",
      autoDetected,
      time: lima.timeStr,
      reason,
    };
  }

  if (resolvedAction === "pausa_fin") {
    const openBreak = await env.DB.prepare(
      "SELECT * FROM attendance_breaks WHERE attendance_id = ? AND end_time IS NULL ORDER BY created_at DESC LIMIT 1"
    )
      .bind(existing.id)
      .first<any>();
    if (!openBreak) {
      throw new AppError(`${spec.full_name} no tiene ninguna pausa activa.`, 400);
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
      autoDetected,
      time: lima.timeStr,
      breakMinutes: dur,
      totalAbsenceMinutes: newAbsence,
    };
  }

  // Salida definitiva o salida de emergencia
  const isEmergency = resolvedAction === "emergencia";
  if (isEmergency && !input.notes?.trim() && !resolvedReason?.toString().trim()) {
    throw new AppError("Debes especificar el motivo de la salida de emergencia.", 400);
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
    action: resolvedAction,
    autoDetected,
    time: lima.timeStr,
    ...metrics,
  };
}

// ============================================================================
// 6B. op_ajustar_asistencia_manual (Solo Admin, auditable)
// ============================================================================
export async function op_ajustar_asistencia_manual(
  env: AppEnv,
  input: {
    attendanceId?: string;
    specialistId: string;
    workDate: string;
    checkIn: string;
    checkOut?: string | null;
    absenceMinutes?: number;
    statusOverride?: "presente" | "tardanza" | "en_permiso" | "salida_emergencia" | "falta";
    notes: string;
  }
) {
  const notes = String(input.notes || "").trim().slice(0, 300);
  if (notes.length < 3) {
    throw new AppError("Debes ingresar una observación obligatoria (mín. 3 caracteres) para el ajuste.", 400);
  }
  if (!isValidIsoDate(input.workDate)) {
    throw new AppError("Fecha de registro inválida (formato YYYY-MM-DD).", 400);
  }
  if (!isValidTimeHHMM(input.checkIn)) {
    throw new AppError("Hora de entrada inválida (formato HH:MM).", 400);
  }
  const checkOut = input.checkOut && String(input.checkOut).trim() ? String(input.checkOut).trim() : null;
  if (checkOut && !isValidTimeHHMM(checkOut)) {
    throw new AppError("Hora de salida inválida (formato HH:MM).", 400);
  }
  if (checkOut && timeToMinutes(checkOut) < timeToMinutes(input.checkIn)) {
    throw new AppError("La hora de salida no puede ser anterior a la hora de entrada.", 400);
  }

  const spec = await env.DB.prepare("SELECT * FROM specialists WHERE id = ?")
    .bind(String(input.specialistId || "").trim())
    .first<any>();
  if (!spec) {
    throw new AppError("Especialista no encontrada.", 404);
  }

  const [attSettings, bonusSettings] = await Promise.all([
    getCachedAttendanceSettings(env),
    getCachedBonusSettings(env),
  ]);
  const lima = getLimaNow();
  const shift = getShiftForDate(attSettings, input.workDate, bonusSettings);

  let existing: any = null;
  if (input.attendanceId) {
    existing = await env.DB.prepare("SELECT * FROM attendances WHERE id = ?")
      .bind(input.attendanceId)
      .first<any>();
  }
  if (!existing) {
    existing = await env.DB.prepare(
      "SELECT * FROM attendances WHERE specialist_id = ? AND work_date = ?"
    )
      .bind(spec.id, input.workDate)
      .first<any>();
  }

  const absenceMinutes = Math.max(
    0,
    Math.min(720, Math.round(Number(input.absenceMinutes ?? existing?.absence_minutes ?? 0)))
  );
  const punctuality = calculatePunctuality(input.checkIn, shift.entryMinutes, shift.entryTolerance);
  const metrics = checkOut
    ? calculateShiftMetrics({
        checkInTime: input.checkIn,
        checkOutTime: checkOut,
        absenceMinutes,
        officialShiftMinutes: shift.officialShiftMinutes,
        overtimeStartMinutes: shift.overtimeStartMinutes,
      })
    : { netWorkedMinutes: 0, owedMinutes: 0, overtimeMinutes: 0 };

  const allowedStatuses = new Set(["presente", "tardanza", "en_permiso", "salida_emergencia", "falta"]);
  const finalStatus =
    input.statusOverride && allowedStatuses.has(input.statusOverride)
      ? input.statusOverride
      : punctuality.status;

  const before = existing
    ? {
        work_date: existing.work_date,
        check_in: existing.check_in,
        check_out: existing.check_out,
        absence_minutes: Number(existing.absence_minutes || 0),
        tardy_minutes: Number(existing.tardy_minutes || 0),
        owed_minutes: Number(existing.owed_minutes || 0),
        overtime_minutes: Number(existing.overtime_minutes || 0),
        status: existing.status,
      }
    : null;

  const attId = existing ? existing.id : newId("att");

  if (existing) {
    await env.DB.prepare(
      `UPDATE attendances
       SET work_date = ?,
           check_in = ?,
           check_out = ?,
           status = ?,
           tardy_minutes = ?,
           absence_minutes = ?,
           owed_minutes = ?,
           overtime_minutes = ?,
           exit_reason = ?,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(
        input.workDate,
        input.checkIn,
        checkOut,
        finalStatus,
        punctuality.tardyMinutes,
        absenceMinutes,
        metrics.owedMinutes,
        metrics.overtimeMinutes,
        notes,
        lima.isoLima,
        attId
      )
      .run();
  } else {
    await env.DB.prepare(
      `INSERT INTO attendances (
        id, specialist_id, work_date, check_in, check_out, status,
        tardy_minutes, absence_minutes, owed_minutes, overtime_minutes,
        exit_type, exit_reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        attId,
        spec.id,
        input.workDate,
        input.checkIn,
        checkOut,
        finalStatus,
        punctuality.tardyMinutes,
        absenceMinutes,
        metrics.owedMinutes,
        metrics.overtimeMinutes,
        checkOut ? (finalStatus === "salida_emergencia" ? "emergencia" : "definitiva") : null,
        notes,
        lima.isoLima,
        lima.isoLima
      )
      .run();
  }

  const after = {
    work_date: input.workDate,
    check_in: input.checkIn,
    check_out: checkOut,
    absence_minutes: absenceMinutes,
    tardy_minutes: punctuality.tardyMinutes,
    owed_minutes: metrics.owedMinutes,
    overtime_minutes: metrics.overtimeMinutes,
    status: finalStatus,
    notes,
  };

  return {
    id: attId,
    specialistId: spec.id,
    specialistName: spec.full_name,
    workDate: input.workDate,
    before,
    after,
    notes,
  };
}

// ============================================================================
// 7. op_dashboard_consolidado
// ============================================================================
function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function resolvePreviousPeriod(
  period: PeriodType,
  startDate: string,
  endDate: string
): { prevStart: string; prevEnd: string; prevLabel: string } {
  const [y, m, d] = startDate.split("-").map(Number);
  if (period === "diario") {
    const prev = shiftIsoDate(startDate, -1);
    return { prevStart: prev, prevEnd: prev, prevLabel: "vs ayer" };
  }
  if (period === "quincenal") {
    if (d <= 15) {
      const prevLast = new Date(Date.UTC(y, m - 1, 0));
      const py = prevLast.getUTCFullYear();
      const pm = String(prevLast.getUTCMonth() + 1).padStart(2, "0");
      const lastDay = String(prevLast.getUTCDate()).padStart(2, "0");
      return {
        prevStart: `${py}-${pm}-16`,
        prevEnd: `${py}-${pm}-${lastDay}`,
        prevLabel: "vs quincena ant.",
      };
    }
    const mm = String(m).padStart(2, "0");
    return {
      prevStart: `${y}-${mm}-01`,
      prevEnd: `${y}-${mm}-15`,
      prevLabel: "vs quincena ant.",
    };
  }
  if (period === "mensual") {
    const prevLast = new Date(Date.UTC(y, m - 1, 0));
    const py = prevLast.getUTCFullYear();
    const pm = String(prevLast.getUTCMonth() + 1).padStart(2, "0");
    const lastDay = String(prevLast.getUTCDate()).padStart(2, "0");
    return {
      prevStart: `${py}-${pm}-01`,
      prevEnd: `${py}-${pm}-${lastDay}`,
      prevLabel: "vs mes ant.",
    };
  }
  const startMs = Date.UTC(y, m - 1, d);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const endMs = Date.UTC(ey, em - 1, ed);
  const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
  return {
    prevStart: shiftIsoDate(startDate, -spanDays),
    prevEnd: shiftIsoDate(startDate, -1),
    prevLabel: "vs periodo ant.",
  };
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

export async function op_dashboard_consolidado(
  env: AppEnv,
  params?: { period?: PeriodType; refDate?: string; endDate?: string }
): Promise<DashboardSummary> {
  const period: PeriodType = params?.period ?? "diario";
  const dateRange = resolvePeriodRange(period, params?.refDate, params?.endDate);
  const { startDate, endDate } = dateRange;
  const { prevStart, prevEnd, prevLabel } = resolvePreviousPeriod(period, startDate, endDate);
  const trendStart = period === "diario" ? shiftIsoDate(endDate, -6) : startDate;
  const trendEnd = endDate;
  const limaToday = getLimaNow().dateStr;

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
    prevSummaryRes,
    trendPayRes,
    trendPosRes,
    trendExpRes,
    upcomingRes,
    todayAttRes,
    topServicesRes,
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

    // 2. Desglose de pagos de citas por método (fecha real de cobro, restando extornos)
    env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -cash_cents ELSE cash_cents END), 0) AS cash_cents,
         COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -yape_cents ELSE yape_cents END), 0) AS yape_cents,
         COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -card_cents ELSE card_cents END), 0) AS card_base_cents,
         COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -card_surcharge_cents ELSE card_surcharge_cents END), 0) AS card_surcharge_cents,
         COUNT(*) FILTER (WHERE payment_method = 'mixto' AND payment_type != 'extorno') AS mixto_count
       FROM appointment_payments
       WHERE status = 'activo' AND paid_date BETWEEN ? AND ?`
    ).bind(startDate, endDate),

    // 3. Servicios de citas que tuvieron cobros/extornos en el periodo (base caja: paid_date) (QA-01)
    env.DB.prepare(
      `WITH period_appts AS (
         SELECT
           appointment_id,
           COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -base_amount_cents ELSE base_amount_cents END), 0) AS net_paid_cents
         FROM appointment_payments
         WHERE status = 'activo' AND paid_date BETWEEN ? AND ?
         GROUP BY appointment_id
         HAVING net_paid_cents != 0
       )
       SELECT
         pa.appointment_id,
         pa.net_paid_cents,
         aps.business_unit,
         aps.category_name,
         COALESCE(aps.subcategory_name, 'General') AS subcategory_name,
         aps.service_price_cents,
         aps.deleted_at
       FROM period_appts pa
       JOIN appointment_services aps ON aps.appointment_id = pa.appointment_id
       ORDER BY pa.appointment_id, aps.created_at ASC`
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

    // 6. Ranking de servicios por especialista (comisión solo si la cita está pagada al 100%) (QA-03)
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
             WHEN aps.business_unit = 'salon_spa' AND a.payment_status = 'total'
               THEN aps.commission_cents
             ELSE 0
           END
         ), 0) AS commission_cents
       FROM appointment_services aps
       JOIN appointments a ON a.id = aps.appointment_id
       WHERE a.status != 'cancelada'
         AND aps.deleted_at IS NULL
         AND a.appointment_date BETWEEN ? AND ?
         AND aps.specialist_id IS NOT NULL
         AND (a.payment_status IN ('parcial','total') OR a.advance_amount_cents > 0)
       GROUP BY aps.specialist_id`
    ).bind(startDate, endDate),

    // 7. Ranking POS por especialista (neto descontando descuento proporcionalmente) (QA-04)
    env.DB.prepare(
      `SELECT
         psi.specialist_id,
         COALESCE(SUM(psi.quantity), 0) AS units_sold,
         COALESCE(SUM(
           CASE
             WHEN ps.subtotal_cents > 0
               THEN CAST(ROUND(psi.subtotal_cents * 1.0 * ps.net_total_cents / ps.subtotal_cents / 100.0) AS INTEGER) * 100
             ELSE psi.subtotal_cents
           END
         ), 0) AS revenue_cents,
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
       WHERE aps.deletion_requested = 1 AND aps.deleted_at IS NULL
       ORDER BY aps.created_at DESC
       LIMIT 100`
    ),

    // 11. Alertas: solicitudes de anulación de gasto
    env.DB.prepare(
      `SELECT id, expense_date, category, description, amount_cents, deletion_request_reason
       FROM expenses
       WHERE deletion_requested = 1 AND status = 'ACTIVO'
       ORDER BY created_at DESC
       LIMIT 100`
    ),

    // 12. Comparativo periodo anterior (1 sola consulta agregada)
    env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM appointments
          WHERE status != 'cancelada'
            AND (payment_status IN ('parcial','total') OR advance_amount_cents > 0)
            AND appointment_date BETWEEN ? AND ?) AS prev_confirmed,
         (SELECT COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -base_amount_cents ELSE base_amount_cents END), 0)
          FROM appointment_payments
          WHERE status = 'activo' AND paid_date BETWEEN ? AND ?) AS prev_appt_income,
         (SELECT COALESCE(SUM(net_total_cents), 0)
          FROM pos_sales
          WHERE sale_date BETWEEN ? AND ?) AS prev_pos_income,
         (SELECT COALESCE(SUM(amount_cents), 0)
          FROM expenses
          WHERE status = 'ACTIVO' AND expense_date BETWEEN ? AND ?) AS prev_expenses`
    ).bind(prevStart, prevEnd, prevStart, prevEnd, prevStart, prevEnd, prevStart, prevEnd),

    // 13. Tendencia diaria: cobros de citas por día
    env.DB.prepare(
      `SELECT paid_date AS d,
              COALESCE(SUM(CASE WHEN payment_type = 'extorno' THEN -base_amount_cents ELSE base_amount_cents END), 0) AS cents
       FROM appointment_payments
       WHERE status = 'activo' AND paid_date BETWEEN ? AND ?
       GROUP BY paid_date`
    ).bind(trendStart, trendEnd),

    // 14. Tendencia diaria: ventas POS por día
    env.DB.prepare(
      `SELECT sale_date AS d, COALESCE(SUM(net_total_cents), 0) AS cents
       FROM pos_sales
       WHERE sale_date BETWEEN ? AND ?
       GROUP BY sale_date`
    ).bind(trendStart, trendEnd),

    // 15. Tendencia diaria: egresos activos por día
    env.DB.prepare(
      `SELECT expense_date AS d, COALESCE(SUM(amount_cents), 0) AS cents
       FROM expenses
       WHERE status = 'ACTIVO' AND expense_date BETWEEN ? AND ?
       GROUP BY expense_date`
    ).bind(trendStart, trendEnd),

    // 16. Próximas citas activas de hoy (operación en vivo)
    env.DB.prepare(
      `SELECT
         a.id,
         a.appointment_code,
         a.client_name,
         a.start_time,
         a.end_time,
         a.balance_cents,
         a.payment_status,
         a.status,
         GROUP_CONCAT(aps.service_name, ' · ') AS services_summary,
         GROUP_CONCAT(DISTINCT aps.specialist_name) AS specialist_names
       FROM appointments a
       LEFT JOIN appointment_services aps ON aps.appointment_id = a.id AND aps.deleted_at IS NULL
       WHERE a.appointment_date = ? AND a.status != 'cancelada'
       GROUP BY a.id
       ORDER BY a.start_time ASC
       LIMIT 6`
    ).bind(limaToday),

    // 17. Asistencia en vivo del equipo hoy
    env.DB.prepare(
      `SELECT specialist_id, status, check_in, check_out, tardy_minutes
       FROM attendances
       WHERE work_date = ?`
    ).bind(limaToday),

    // 18. Top 5 servicios más vendidos en el periodo
    env.DB.prepare(
      `SELECT
         aps.service_name,
         aps.category_name,
         COUNT(*) AS cnt,
         COALESCE(SUM(
           CASE
             WHEN a.payment_status = 'total' THEN aps.service_price_cents
             ELSE aps.advance_allocated_cents
           END
         ), 0) AS rev_cents
       FROM appointment_services aps
       JOIN appointments a ON a.id = aps.appointment_id
       WHERE a.status != 'cancelada'
         AND aps.deleted_at IS NULL
         AND a.appointment_date BETWEEN ? AND ?
       GROUP BY aps.service_name, aps.category_name
       ORDER BY cnt DESC, rev_cents DESC
       LIMIT 5`
    ).bind(startDate, endDate),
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

  // Agrupar servicios por cita y prorratear exactamente el monto neto cobrado en el periodo (QA-01)
  const paidByAppt = new Map<
    string,
    {
      netPaidCents: number;
      rows: Array<{
        business_unit: string;
        category_name: string;
        subcategory_name: string;
        service_price_cents: number;
        deleted_at: string | null;
      }>;
    }
  >();

  for (const row of (unitServicesRes.results ?? []) as any[]) {
    const apptId = String(row.appointment_id);
    let bucket = paidByAppt.get(apptId);
    if (!bucket) {
      bucket = { netPaidCents: Number(row.net_paid_cents || 0), rows: [] };
      paidByAppt.set(apptId, bucket);
    }
    bucket.rows.push({
      business_unit: String(row.business_unit),
      category_name: String(row.category_name),
      subcategory_name: String(row.subcategory_name || "General"),
      service_price_cents: Number(row.service_price_cents || 0),
      deleted_at: row.deleted_at ?? null,
    });
  }

  for (const { netPaidCents, rows } of paidByAppt.values()) {
    const activeRows = rows.filter((r) => !r.deleted_at);
    const targetRows = activeRows.length > 0 ? activeRows : rows;
    if (targetRows.length === 0 || netPaidCents === 0) continue;

    const sign = netPaidCents < 0 ? -1 : 1;
    const absAmount = Math.abs(netPaidCents);
    const totalTargetPrice = targetRows.reduce((acc, r) => acc + Math.max(0, r.service_price_cents), 0);

    // Si el pago excede la suma de precios (caso borde), prorratear sobre el total real
    const allocs =
      totalTargetPrice >= absAmount
        ? distributeAdvanceStrictInteger(
            targetRows.map((r) => ({ price_cents: r.service_price_cents })),
            absAmount
          )
        : targetRows.map((r, idx) => (idx === 0 ? absAmount : 0));

    targetRows.forEach((r, idx) => {
      const col = sign * (allocs[idx] ?? 0);
      const cnt = sign > 0 ? 1 : 0;
      if (r.business_unit === "micropigmentacion") {
        microIncomeCents += col;
        const prev = microSubMap.get(r.subcategory_name) ?? { servicesCount: 0, collectedCents: 0 };
        microSubMap.set(r.subcategory_name, {
          servicesCount: prev.servicesCount + cnt,
          collectedCents: prev.collectedCents + col,
        });
      } else {
        salonServicesCents += col;
        const prev = salonCatMap.get(r.category_name) ?? { servicesCount: 0, collectedCents: 0 };
        salonCatMap.set(r.category_name, {
          servicesCount: prev.servicesCount + cnt,
          collectedCents: prev.collectedCents + col,
        });
      }
    });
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

  const confirmedAppointmentsCount = Number(apptKpi.confirmadas || 0);
  const posSalesCount = Number(posK.sales_count || 0);
  const totalTransactions = confirmedAppointmentsCount + posSalesCount;
  const avgTicketCents =
    totalTransactions > 0 ? Math.round(totalIncomeCents / totalTransactions / 100) * 100 : 0;

  // Comparativo vs periodo anterior
  const prevRow = (prevSummaryRes.results?.[0] as any) || {};
  const prevTotalIncomeCents =
    Number(prevRow.prev_appt_income || 0) + Number(prevRow.prev_pos_income || 0);
  const prevExpensesTotalCents = Number(prevRow.prev_expenses || 0);
  const prevNetProfitCents = prevTotalIncomeCents - prevExpensesTotalCents;
  const prevConfirmedAppointmentsCount = Number(prevRow.prev_confirmed || 0);

  // Tendencia diaria (ingresos vs egresos por día)
  const incomeByDay = new Map<string, number>();
  for (const r of (trendPayRes.results ?? []) as Array<{ d: string; cents: number }>) {
    incomeByDay.set(r.d, (incomeByDay.get(r.d) ?? 0) + Number(r.cents || 0));
  }
  for (const r of (trendPosRes.results ?? []) as Array<{ d: string; cents: number }>) {
    incomeByDay.set(r.d, (incomeByDay.get(r.d) ?? 0) + Number(r.cents || 0));
  }
  const expByDay = new Map<string, number>();
  for (const r of (trendExpRes.results ?? []) as Array<{ d: string; cents: number }>) {
    expByDay.set(r.d, Number(r.cents || 0));
  }
  const dailyTrend: DashboardSummary["dailyTrend"] = [];
  let cursorDate = trendStart;
  for (let guard = 0; guard < 35 && cursorDate <= trendEnd; guard++) {
    const inc = incomeByDay.get(cursorDate) ?? 0;
    const exp = expByDay.get(cursorDate) ?? 0;
    const [, mm, dd] = cursorDate.split("-");
    dailyTrend.push({
      date: cursorDate,
      label: `${dd}/${mm}`,
      incomeCents: inc,
      expensesCents: exp,
      netCents: inc - exp,
    });
    cursorDate = shiftIsoDate(cursorDate, 1);
  }

  // Próximas citas de hoy
  const upcomingAppointments: DashboardSummary["upcomingAppointments"] = (
    (upcomingRes.results ?? []) as any[]
  ).map((r) => ({
    id: String(r.id),
    appointmentCode: String(r.appointment_code || ""),
    clientName: String(r.client_name || ""),
    startTime: String(r.start_time || ""),
    endTime: String(r.end_time || ""),
    balanceCents: Number(r.balance_cents || 0),
    paymentStatus: String(r.payment_status || "sin_pago"),
    status: String(r.status || "programada"),
    servicesSummary: String(r.services_summary || "Servicio"),
    specialistNames: String(r.specialist_names || "—"),
  }));

  // Estado del equipo hoy (Asistencia QR)
  const attTodayMap = new Map<string, any>();
  for (const a of (todayAttRes.results ?? []) as any[]) {
    attTodayMap.set(String(a.specialist_id), a);
  }
  const teamToday: DashboardSummary["teamToday"] = ((specialistsRes.results ?? []) as any[]).map(
    (sp) => {
      const att = attTodayMap.get(String(sp.id));
      const rawStatus = att?.status as
        | "presente"
        | "tardanza"
        | "en_permiso"
        | "salida_emergencia"
        | undefined;
      return {
        specialistId: String(sp.id),
        fullName: String(sp.full_name),
        specialty: String(sp.specialty),
        status: rawStatus ?? "sin_marcar",
        checkIn: att?.check_in ?? null,
        checkOut: att?.check_out ?? null,
        tardyMinutes: Number(att?.tardy_minutes || 0),
      };
    }
  );

  // Top 5 servicios más vendidos
  const topServices: DashboardSummary["topServices"] = (
    (topServicesRes.results ?? []) as any[]
  ).map((r) => ({
    serviceName: String(r.service_name || ""),
    categoryName: String(r.category_name || ""),
    count: Number(r.cnt || 0),
    revenueCents: Number(r.rev_cents || 0),
  }));

  return {
    dateRange,
    kpis: {
      appointmentsCount: Number(apptKpi.total_citas || 0),
      confirmedAppointmentsCount,
      posSalesCount,
      totalIncomeCents,
      salonSpaIncomeCents,
      micropigmentationIncomeCents: microIncomeCents,
      posIncomeCents,
      expensesTotalCents,
      expensesCount: Number(expK.exp_count || 0),
      netProfitCents,
      cardSurchargeTotalCents: tarjetaSurchargeCents,
      pendingBalanceCents: Number(apptKpi.saldo_pendiente || 0),
      avgTicketCents,
    },
    comparison: {
      prevLabel,
      prevTotalIncomeCents,
      prevExpensesTotalCents,
      prevNetProfitCents,
      prevConfirmedAppointmentsCount,
      incomeDeltaPct: calcDeltaPct(totalIncomeCents, prevTotalIncomeCents),
      expensesDeltaPct: calcDeltaPct(expensesTotalCents, prevExpensesTotalCents),
      profitDeltaPct: calcDeltaPct(netProfitCents, prevNetProfitCents),
      appointmentsDeltaPct: calcDeltaPct(confirmedAppointmentsCount, prevConfirmedAppointmentsCount),
    },
    dailyTrend,
    upcomingAppointments,
    teamToday,
    topServices,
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
