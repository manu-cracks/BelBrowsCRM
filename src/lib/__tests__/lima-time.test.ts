import { describe, expect, it } from "vitest";
import {
  calculatePunctuality,
  calculateShiftMetrics,
  formatDurationExtended,
  isValidIsoDate,
  isValidTimeHHMM,
  resolvePeriodRange,
} from "../lima-time";

describe("lima-time", () => {
  it("valida fechas ISO reales y rechaza fechas imposibles", () => {
    expect(isValidIsoDate("2024-02-29")).toBe(true); // bisiesto
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-02-31")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("invalid")).toBe(false);
  });

  it("valida formato de hora HH:MM", () => {
    expect(isValidTimeHHMM("09:00")).toBe(true);
    expect(isValidTimeHHMM("23:59")).toBe(true);
    expect(isValidTimeHHMM("24:00")).toBe(false);
    expect(isValidTimeHHMM("09:60")).toBe(false);
    expect(isValidTimeHHMM("9:00")).toBe(false);
  });

  it("limita el rango personalizado a máximo 366 días", () => {
    const range = resolvePeriodRange("rango", "2020-01-01", "2026-12-31");
    expect(range.startDate).toBe("2020-01-01");
    expect(range.endDate).toBe("2021-01-01");
  });

  it("calcula quincena y mes en año bisiesto correctamente", () => {
    const q2 = resolvePeriodRange("quincenal", "2024-02-20");
    expect(q2.startDate).toBe("2024-02-16");
    expect(q2.endDate).toBe("2024-02-29");
  });

  it("calcula puntualidad y métricas de turno", () => {
    expect(calculatePunctuality("09:05", 540, 5)).toEqual({ status: "presente", tardyMinutes: 0 });
    expect(calculatePunctuality("09:12", 540, 5)).toEqual({ status: "tardanza", tardyMinutes: 7 });

    const metrics = calculateShiftMetrics({
      checkInTime: "09:00",
      checkOutTime: "21:30",
      absenceMinutes: 30,
      officialShiftMinutes: 720,
      overtimeStartMinutes: 1270,
    });
    expect(metrics.netWorkedMinutes).toBe(720);
    expect(metrics.owedMinutes).toBe(0);
    expect(metrics.overtimeMinutes).toBe(20);
  });

  it("resuelve período anual y formatea duraciones extendidas en días, horas y minutos", () => {
    const annual = resolvePeriodRange("anual", "2026-07-15");
    expect(annual).toEqual({
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      label: "Año 2026",
    });
    expect(formatDurationExtended(0)).toBe("0m");
    expect(formatDurationExtended(45)).toBe("45m");
    expect(formatDurationExtended(135)).toBe("2h 15m");
    expect(formatDurationExtended(1505)).toBe("1d 1h 5m");
  });
});
