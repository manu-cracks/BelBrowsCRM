import { describe, expect, it } from "vitest";
import {
  calculateCardSurchargeCents,
  calculateServiceCommissionCents,
  distributeAdvanceStrictInteger,
  formatSoles,
  solesToCents,
} from "../finance-math";

describe("finance-math", () => {
  it("convierte soles a céntimos con redondeo seguro y rechaza negativos/NaN", () => {
    expect(solesToCents(19.99)).toBe(1999);
    expect(solesToCents("0.1")).toBe(10);
    expect(solesToCents(-5)).toBe(0);
    expect(solesToCents("abc")).toBe(0);
  });

  it("calcula recargo de tarjeta redondeado al céntimo", () => {
    expect(calculateCardSurchargeCents(10000, 3)).toBe(300);
    expect(calculateCardSurchargeCents(3333, 3)).toBe(100);
    expect(calculateCardSurchargeCents(0, 3)).toBe(0);
    expect(calculateCardSurchargeCents(-100, 3)).toBe(0);
  });

  it("calcula comisiones: 0 en micropigmentación, % o monto fijo en salon_spa", () => {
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
    ).toBe(3150);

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

  it("formatea soles en formato peruano", () => {
    expect(formatSoles(12550)).toContain("125.50");
  });
});
