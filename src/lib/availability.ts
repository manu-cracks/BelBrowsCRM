import {
  generateHalfHourSlots,
  getLimaNow,
  getShiftForDate,
  minutesToTime,
  timeToMinutes,
} from "./lima-time";
import type {
  AppointmentRow,
  AttendanceSettings,
  ServiceRecord,
  SpecialistBlock,
  SpecialistRecord,
  SpecialistSkill,
} from "./types";

export interface SlotServicePlan {
  serviceId: string;
  serviceName: string;
  specialistId: string;
  specialistName: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export interface ComputedSlot {
  time: string;
  status: "disponible" | "pasado" | "lleno";
  isSelectable: boolean;
  overallEndTime: string;
  reason?: string;
  plans?: SlotServicePlan[];
}

export function isSpecialistBlockedOnDate(
  specialistId: string,
  dateStr: string,
  blocks: SpecialistBlock[]
): boolean {
  return blocks.some(
    (b) =>
      b.is_active === 1 &&
      b.specialist_id === specialistId &&
      dateStr >= b.start_date &&
      dateStr <= b.end_date
  );
}

export function getEligibleSpecialists(
  service: ServiceRecord,
  specialists: SpecialistRecord[],
  skills: SpecialistSkill[]
): SpecialistRecord[] {
  const active = specialists.filter((s) => s.is_active === 1);
  if (service.business_unit === "micropigmentacion") {
    const micro = active.filter((s) => {
      const hasSkill = skills.some(
        (sk) =>
          sk.specialist_id === s.id &&
          (sk.service_id === service.id || sk.category_id === service.category_id)
      );
      return hasSkill || s.specialty.toLowerCase().includes("micropigment");
    });
    if (micro.length > 0) return micro;
  }

  const skilled = active.filter((s) =>
    skills.some(
      (sk) =>
        sk.specialist_id === s.id &&
        (sk.service_id === service.id || sk.category_id === service.category_id)
    )
  );
  if (skilled.length > 0) return skilled;

  return active.filter((s) => !s.specialty.toLowerCase().includes("micropigment"));
}

export function isSpecialistBusyInWindow(
  specialistId: string,
  dateStr: string,
  startMin: number,
  endMin: number,
  appointments: AppointmentRow[]
): boolean {
  for (const appt of appointments) {
    if (appt.appointment_date !== dateStr) continue;
    if (appt.status === "cancelada" || appt.status === "completada") continue;

    const items = appt.services ?? [];
    for (const item of items) {
      if (item.specialist_id !== specialistId) continue;
      if (item.status === "completada" || item.released_at) continue;
      const itemStart = timeToMinutes(item.start_time || appt.start_time);
      const itemEnd = timeToMinutes(item.end_time || appt.end_time);
      if (startMin < itemEnd && endMin > itemStart) {
        return true;
      }
    }
  }
  return false;
}

export function getSpecialistOccupancySummary(
  specialistId: string,
  dateStr: string,
  appointments: AppointmentRow[],
  blocks: SpecialistBlock[]
): {
  blockedReason: string | null;
  busyRanges: Array<{ start: string; end: string; clientName: string }>;
} {
  const activeBlock = blocks.find(
    (b) =>
      b.is_active === 1 &&
      b.specialist_id === specialistId &&
      dateStr >= b.start_date &&
      dateStr <= b.end_date
  );

  const busyRanges: Array<{ start: string; end: string; clientName: string }> = [];
  for (const appt of appointments) {
    if (appt.appointment_date !== dateStr) continue;
    if (appt.status === "cancelada" || appt.status === "completada") continue;
    for (const item of appt.services ?? []) {
      if (item.specialist_id !== specialistId) continue;
      if (item.status === "completada" || item.released_at) continue;
      busyRanges.push({
        start: item.start_time || appt.start_time,
        end: item.end_time || appt.end_time,
        clientName: appt.client_name,
      });
    }
  }
  busyRanges.sort((a, b) => a.start.localeCompare(b.start));

  return {
    blockedReason: activeBlock ? activeBlock.reason || "Bloqueada" : null,
    busyRanges,
  };
}

export function computeHalfHourAvailability(params: {
  dateStr: string;
  selectedServices: ServiceRecord[];
  specialists: SpecialistRecord[];
  skills: SpecialistSkill[];
  blocks: SpecialistBlock[];
  appointments: AppointmentRow[];
  attendanceSettings: AttendanceSettings;
  forcedSpecialistId?: string;
  selectedSpecialistIds?: Array<string | undefined>;
}): ComputedSlot[] {
  const {
    dateStr,
    selectedServices,
    specialists,
    skills,
    blocks,
    appointments,
    attendanceSettings,
    forcedSpecialistId,
    selectedSpecialistIds,
  } = params;

  const shift = getShiftForDate(attendanceSettings, dateStr);
  if (shift.isClosed) {
    return [];
  }
  const allSlots = generateHalfHourSlots(shift.entryTime, shift.exitTime);
  const limaNow = getLimaNow();
  const isPastDate = dateStr < limaNow.dateStr;
  const isToday = dateStr === limaNow.dateStr;

  const servicesToPlan = selectedServices;
  const totalDuration = servicesToPlan.reduce((sum, s) => sum + s.duration_minutes, 0) || 30;

  return allSlots.map((slotTime) => {
    const slotStartMin = timeToMinutes(slotTime);
    const overallEndMin = slotStartMin + totalDuration;
    const overallEndTime = minutesToTime(overallEndMin);

    if (isPastDate || (isToday && slotStartMin <= limaNow.totalMinutes)) {
      return {
        time: slotTime,
        status: "pasado",
        isSelectable: false,
        overallEndTime,
        reason: "Horario transcurrido",
      };
    }

    if (servicesToPlan.length > 0 && overallEndMin > shift.exitMinutes) {
      return {
        time: slotTime,
        status: "lleno",
        isSelectable: false,
        overallEndTime,
        reason: `Excede el horario de cierre (${shift.exitTime})`,
      };
    }

    if (servicesToPlan.length === 0) {
      return {
        time: slotTime,
        status: "disponible",
        isSelectable: true,
        overallEndTime,
      };
    }

    let cursorMin = slotStartMin;
    const plans: SlotServicePlan[] = [];
    let bottleneck: string | undefined;

    for (let srvIdx = 0; srvIdx < servicesToPlan.length; srvIdx++) {
      const srv = servicesToPlan[srvIdx];
      const srvEndMin = cursorMin + srv.duration_minutes;
      const explicitSpecId = forcedSpecialistId || selectedSpecialistIds?.[srvIdx];

      let candidates: SpecialistRecord[];
      if (explicitSpecId) {
        candidates = specialists.filter((s) => s.is_active === 1 && s.id === explicitSpecId);
      } else {
        candidates = getEligibleSpecialists(srv, specialists, skills);
      }

      const freeCandidate = candidates.find((cand) => {
        if (isSpecialistBlockedOnDate(cand.id, dateStr, blocks)) return false;
        if (isSpecialistBusyInWindow(cand.id, dateStr, cursorMin, srvEndMin, appointments)) {
          return false;
        }
        return true;
      });

      if (!freeCandidate) {
        if (explicitSpecId && candidates[0]) {
          const spName = candidates[0].full_name.split(" ")[0];
          const isBlocked = isSpecialistBlockedOnDate(explicitSpecId, dateStr, blocks);
          bottleneck = isBlocked
            ? `${spName} está bloqueada en esta fecha`
            : `${spName} ocupada en ${minutesToTime(cursorMin)}–${minutesToTime(srvEndMin)}`;
        } else {
          bottleneck = `Sin disponibilidad para ${srv.name}`;
        }
        break;
      }

      plans.push({
        serviceId: srv.id,
        serviceName: srv.name,
        specialistId: freeCandidate.id,
        specialistName: freeCandidate.full_name,
        startTime: minutesToTime(cursorMin),
        endTime: minutesToTime(srvEndMin),
        durationMinutes: srv.duration_minutes,
      });
      cursorMin = srvEndMin;
    }

    if (bottleneck) {
      return {
        time: slotTime,
        status: "lleno",
        isSelectable: false,
        overallEndTime,
        reason: bottleneck,
      };
    }

    return {
      time: slotTime,
      status: "disponible",
      isSelectable: true,
      overallEndTime,
      plans,
    };
  });
}
