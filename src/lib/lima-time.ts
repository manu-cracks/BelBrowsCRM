import type { AttendanceSettings, BonusSetting } from "./types";

const LIMA_TZ = "America/Lima";

export function getLimaNow(): {
  dateStr: string;
  timeStr: string;
  isoLima: string;
  totalMinutes: number;
  dayOfWeek: number;
} {
  const now = new Date();
  const dateStr = now.toLocaleDateString("en-CA", { timeZone: LIMA_TZ });
  const timeFull = now.toLocaleTimeString("en-GB", {
    timeZone: LIMA_TZ,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const timeStr = timeFull.slice(0, 5);
  const totalMinutes = timeToMinutes(timeStr);
  const [y, m, d] = dateStr.split("-").map(Number);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  return {
    dateStr,
    timeStr,
    isoLima: `${dateStr}T${timeFull}-05:00`,
    totalMinutes,
    dayOfWeek,
  };
}

export function getDayOfWeekFromDate(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

export function timeToMinutes(timeStr: string): number {
  if (!timeStr || !timeStr.includes(":")) return 0;
  const [h, m] = timeStr.slice(0, 5).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(minutes: number): string {
  const clamped = Math.max(0, Math.floor(minutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function getShiftForDate(
  settings: AttendanceSettings,
  dateStr: string,
  bonusSettings?: BonusSetting[]
): {
  isSunday: boolean;
  dayOfWeek: number;
  entryTime: string;
  exitTime: string;
  entryMinutes: number;
  exitMinutes: number;
  entryTolerance: number;
  exitTolerance: number;
  overtimeStartMinutes: number;
  officialShiftMinutes: number;
  isClosed: boolean;
} {
  const dayOfWeek = getDayOfWeekFromDate(dateStr);
  const isSunday = dayOfWeek === 0;
  const isClosed = isSunday && Number(settings.sunday_enabled ?? 0) === 0;

  const entryTime = isSunday ? settings.sunday_entry_time : settings.weekday_entry_time;
  const exitTime = isSunday ? settings.sunday_exit_time : settings.weekday_exit_time;
  const entryTolerance = isSunday
    ? settings.sunday_entry_tolerance_min
    : settings.weekday_entry_tolerance_min;
  const exitTolerance = isSunday
    ? settings.sunday_exit_tolerance_min
    : settings.weekday_exit_tolerance_min;

  const entryMinutes = timeToMinutes(entryTime);
  const exitMinutes = timeToMinutes(exitTime);

  const bonusRule = bonusSettings?.find((b) => b.day_of_week === dayOfWeek && b.is_active === 1);
  const defaultOvertimeStart = exitMinutes + exitTolerance;
  const overtimeStartMinutes = bonusRule
    ? Math.max(defaultOvertimeStart, timeToMinutes(bonusRule.bonus_start_time))
    : defaultOvertimeStart;

  return {
    isSunday,
    dayOfWeek,
    entryTime,
    exitTime,
    entryMinutes,
    exitMinutes,
    entryTolerance,
    exitTolerance,
    overtimeStartMinutes,
    officialShiftMinutes: isClosed ? 0 : Math.max(0, exitMinutes - entryMinutes),
    isClosed,
  };
}

/** Devuelve el siguiente día laborable (saltando domingos si están deshabilitados). */
export function getNextOpenDate(settings: AttendanceSettings, fromDateStr: string): string {
  const d = new Date(`${fromDateStr}T12:00:00Z`);
  for (let i = 0; i < 7; i++) {
    const iso = d.toISOString().slice(0, 10);
    if (!getShiftForDate(settings, iso).isClosed) {
      return iso;
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return fromDateStr;
}

export function generateHalfHourSlots(openTime: string, closeTime: string): string[] {
  const start = timeToMinutes(openTime);
  const end = timeToMinutes(closeTime);
  if (end <= start) return [];
  const slots: string[] = [];
  for (let m = start; m < end; m += 30) {
    slots.push(minutesToTime(m));
  }
  return slots;
}

export function calculatePunctuality(checkInTime: string, entryMinutes: number, entryTolerance: number) {
  const inMinutes = timeToMinutes(checkInTime);
  const maxAllowed = entryMinutes + entryTolerance;
  if (inMinutes > maxAllowed) {
    return {
      status: "tardanza" as const,
      tardyMinutes: inMinutes - maxAllowed,
    };
  }
  return {
    status: "presente" as const,
    tardyMinutes: 0,
  };
}

export function calculateShiftMetrics(params: {
  checkInTime: string;
  checkOutTime: string;
  absenceMinutes: number;
  officialShiftMinutes: number;
  overtimeStartMinutes: number;
}) {
  const inMin = timeToMinutes(params.checkInTime);
  const outMin = timeToMinutes(params.checkOutTime);
  const gross = Math.max(0, outMin - inMin);
  const netWorked = Math.max(0, gross - Math.max(0, params.absenceMinutes));
  const owedMinutes = netWorked < params.officialShiftMinutes ? params.officialShiftMinutes - netWorked : 0;
  const overtimeMinutes =
    outMin > params.overtimeStartMinutes ? outMin - params.overtimeStartMinutes : 0;

  return {
    netWorkedMinutes: netWorked,
    owedMinutes,
    overtimeMinutes,
  };
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeHHMM(timeStr: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(timeStr)) return false;
  const [h, m] = timeStr.split(":").map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function resolvePeriodRange(
  period: "diario" | "quincenal" | "mensual" | "anual" | "rango",
  refDate?: string,
  customEnd?: string
): { startDate: string; endDate: string; label: string } {
  const today = refDate && isValidIsoDate(refDate) ? refDate : getLimaNow().dateStr;
  const [yStr, mStr, dStr] = today.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const pad = (n: number) => String(n).padStart(2, "0");

  if (period === "anual") {
    return {
      startDate: `${year}-01-01`,
      endDate: `${year}-12-31`,
      label: `Año ${year}`,
    };
  }

  if (period === "rango" && customEnd && isValidIsoDate(customEnd)) {
    const start = today <= customEnd ? today : customEnd;
    let end = today <= customEnd ? customEnd : today;
    // Limitar rango máximo a 366 días para evitar escaneos masivos en D1
    const startMs = Date.parse(`${start}T00:00:00Z`);
    const endMs = Date.parse(`${end}T00:00:00Z`);
    const maxRangeMs = 366 * 24 * 60 * 60 * 1000;
    if (endMs - startMs > maxRangeMs) {
      end = new Date(startMs + maxRangeMs).toISOString().slice(0, 10);
    }
    return { startDate: start, endDate: end, label: `${start} al ${end}` };
  }

  if (period === "quincenal") {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day <= 15) {
      return {
        startDate: `${year}-${pad(month)}-01`,
        endDate: `${year}-${pad(month)}-15`,
        label: `1ra Quincena ${pad(month)}/${year}`,
      };
    }
    return {
      startDate: `${year}-${pad(month)}-16`,
      endDate: `${year}-${pad(month)}-${pad(lastDay)}`,
      label: `2da Quincena ${pad(month)}/${year}`,
    };
  }

  if (period === "mensual") {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      startDate: `${year}-${pad(month)}-01`,
      endDate: `${year}-${pad(month)}-${pad(lastDay)}`,
      label: `Mes ${pad(month)}/${year}`,
    };
  }

  return { startDate: today, endDate: today, label: `Día ${today}` };
}

export function formatMinutesLabel(minutes: number): string {
  if (!minutes || minutes <= 0) return "0m";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatDurationExtended(minutes: number): string {
  if (!minutes || minutes <= 0) return "0m";
  const totalMin = Math.floor(minutes);
  const days = Math.floor(totalMin / 1440);
  const remAfterDays = totalMin % 1440;
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins}m`);
  return parts.join(" ");
}
