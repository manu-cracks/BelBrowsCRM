import type { BusinessUnit } from "./types";

export function formatSoles(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  const soles = Math.round(safe / 100);
  return `S/\u00A0${soles.toLocaleString("es-PE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

/**
 * Formatea montos preservando céntimos exactos cuando existen (ej. recargo +3% de tarjeta: S/ 92.70),
 * y sin decimales cuando el monto es exacto en soles enteros (ej. S/ 90).
 */
export function formatSolesExact(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const hasDecimals = Math.abs(safe) % 100 !== 0;
  const soles = safe / 100;
  return `S/\u00A0${soles.toLocaleString("es-PE", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
}

export function solesToCents(soles: number | string): number {
  const num = typeof soles === "string" ? parseFloat(soles) : soles;
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num) * 100;
}

export function isWholeSolesCents(cents: number): boolean {
  return Number.isInteger(cents) && cents >= 0 && cents % 100 === 0;
}

/**
 * Calcula el recargo por pago con tarjeta (3% por defecto) redondeado al céntimo más cercano,
 * manteniendo el monto neto separado del recargo financiero.
 */
export function calculateCardSurchargeCents(cardBaseCents: number, surchargePct: number = 3.0): number {
  if (!cardBaseCents || cardBaseCents <= 0 || !surchargePct || surchargePct <= 0) {
    return 0;
  }
  return Math.round((cardBaseCents * surchargePct) / 100);
}

/**
 * Calcula la comisión de un servicio:
 * - Si pertenece a 'micropigmentacion' (atendido por la dueña), la comisión es 0.
 * - Si es 'salon_spa', aplica porcentaje o monto fijo según configuración del servicio.
 */
export function calculateServiceCommissionCents(params: {
  businessUnit: BusinessUnit;
  priceCents: number;
  commissionType: "percent" | "fixed";
  commissionValue: number;
}): number {
  if (params.businessUnit === "micropigmentacion") {
    return 0;
  }
  if (params.commissionValue <= 0 || params.priceCents <= 0) {
    return 0;
  }
  if (params.commissionType === "fixed") {
    const wholeFixed = Math.round(params.commissionValue / 100) * 100;
    return Math.min(params.priceCents, wholeFixed);
  }
  return Math.round((params.priceCents * params.commissionValue) / 10000) * 100;
}

/**
 * Prorrateo Estricto en Soles Enteros (Proporcional Truncado + Ajuste de Residuo).
 * Garantiza que:
 * 1. Cada servicio reciba unidades enteras de Soles cuando el total sea entero.
 * 2. Cualquier sol residual o céntimo sobrante se inyecte en el servicio de mayor precio.
 * 3. La suma exacta de los montos asignados sea idéntica al adelanto total cobrado.
 */
export function distributeAdvanceStrictInteger(
  services: Array<{ price_cents: number }>,
  totalAdvanceCents: number
): number[] {
  if (!services || services.length === 0) return [];
  if (totalAdvanceCents <= 0) return services.map(() => 0);
  if (services.length === 1) {
    return [Math.min(totalAdvanceCents, services[0].price_cents)];
  }

  const totalPriceCents = services.reduce((acc, s) => acc + Math.max(0, s.price_cents), 0);
  if (totalPriceCents <= 0) return services.map(() => 0);

  if (totalAdvanceCents >= totalPriceCents) {
    return services.map((s) => Math.max(0, s.price_cents));
  }

  const advanceSoles = Math.floor(totalAdvanceCents / 100);
  const centsRemainder = totalAdvanceCents - advanceSoles * 100;

  let maxPriceIdx = 0;
  let maxPrice = -1;
  services.forEach((s, idx) => {
    if (s.price_cents > maxPrice) {
      maxPrice = s.price_cents;
      maxPriceIdx = idx;
    }
  });

  const truncatedSoles = services.map((s) => {
    const raw = (Math.max(0, s.price_cents) / totalPriceCents) * advanceSoles;
    return Math.floor(raw);
  });

  const sumTruncated = truncatedSoles.reduce((acc, v) => acc + v, 0);
  const residueSoles = advanceSoles - sumTruncated;

  const allocatedSoles = [...truncatedSoles];
  allocatedSoles[maxPriceIdx] += residueSoles;

  return allocatedSoles.map((soles, idx) => {
    const cents = soles * 100;
    return idx === maxPriceIdx ? cents + centsRemainder : cents;
  });
}
