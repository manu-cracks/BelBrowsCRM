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
} {
  const dayOfWeek = getDayOfWeekFromDate(dateStr);
  const isSunday = dayOfWeek === 0;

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
    officialShiftMinutes: Math.max(0, exitMinutes - entryMinutes),
  };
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

export function resolvePeriodRange(
  period: "diario" | "quincenal" | "mensual" | "rango",
  refDate?: string,
  customEnd?: string
): { startDate: string; endDate: string; label: string } {
  const today = refDate && /^\d{4}-\d{2}-\d{2}$/.test(refDate) ? refDate : getLimaNow().dateStr;
  const [yStr, mStr, dStr] = today.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const pad = (n: number) => String(n).padStart(2, "0");

  if (period === "rango" && customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd)) {
    const start = today <= customEnd ? today : customEnd;
    const end = today <= customEnd ? customEnd : today;
    return { startDate: start, endDate: end, label: `${start} al ${end}` };
  }

  if (period === "quincenal") {
    const lastDay = new Date(year, month, 0).getDate();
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
    const lastDay = new Date(year, month, 0).getDate();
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
