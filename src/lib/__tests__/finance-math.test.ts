import { describe, expect, it } from "vitest";
import {
  calculateCardSurchargeCents,
  calculateServiceCommissionCents,
  distributeAdvanceStrictInteger,
  formatSoles,
  isWholeSolesCents,
  solesToCents,
} from "../finance-math";

describe("finance-math", () => {
  it("convierte soles a enteros exactos sin decimales y rechaza negativos/NaN", () => {
    expect(solesToCents(20)).toBe(2000);
    expect(solesToCents("125")).toBe(12500);
    expect(solesToCents(19.99)).toBe(2000);
    expect(solesToCents(-5)).toBe(0);
    expect(solesToCents("abc")).toBe(0);
    expect(isWholeSolesCents(5000)).toBe(true);
    expect(isWholeSolesCents(5050)).toBe(false);
  });

  it("calcula recargo de tarjeta redondeado al céntimo (utilidad histórica)", () => {
    expect(calculateCardSurchargeCents(10000, 3)).toBe(300);
    expect(calculateCardSurchargeCents(3333, 3)).toBe(100);
    expect(calculateCardSurchargeCents(0, 3)).toBe(0);
    expect(calculateCardSurchargeCents(-100, 3)).toBe(0);
  });

  it("calcula comisiones en soles enteros: 0 en micropigmentación, % o monto fijo en salon_spa", () => {
    expect(
      calculateServiceCommissionCents({
        businessUnit: "micropigmentacion",
        priceCents: 35000,
        commissionType: "percent",
        commissionValue: 40,
      })
    ).toBe(0);

    expect(
      calculateServiceCommissionCents({
        businessUnit: "salon_spa",
        priceCents: 9000,
        commissionType: "percent",
        commissionValue: 35,
      })
    ).toBe(3200); // 31.50 redondeado a sol entero exacto: S/ 32

    expect(
      calculateServiceCommissionCents({
        businessUnit: "salon_spa",
        priceCents: 2000,
        commissionType: "fixed",
        commissionValue: 5000,
      })
    ).toBe(2000);
  });

  it("prorratea adelanto en soles enteros manteniendo suma exacta", () => {
    const services = [{ price_cents: 9000 }, { price_cents: 6000 }, { price_cents: 3000 }];
    const allocated = distributeAdvanceStrictInteger(services, 5000);
    expect(allocated.reduce((a, b) => a + b, 0)).toBe(5000);
    expect(allocated.every((v) => v % 100 === 0)).toBe(true);
    expect(allocated[0]).toBeGreaterThanOrEqual(allocated[1]);
  });

  it("formatea soles sin decimales en formato peruano", () => {
    expect(formatSoles(12500)).toMatch(/S\/\s?125$/);
    expect(formatSoles(0)).toMatch(/S\/\s?0$/);
  });
});
