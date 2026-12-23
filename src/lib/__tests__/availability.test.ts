import { describe, expect, it } from "vitest";
import { computeHalfHourAvailability, isSpecialistBusyInWindow } from "../availability";
import type {
  AppointmentRow,
  AttendanceSettings,
  ServiceRecord,
  SpecialistRecord,
  SpecialistSkill,
} from "../types";

const SETTINGS: AttendanceSettings = {
  id: 1,
  weekday_entry_time: "09:00",
  weekday_exit_time: "21:00",
  weekday_entry_tolerance_min: 5,
  weekday_exit_tolerance_min: 10,
  sunday_entry_time: "10:00",
  sunday_exit_time: "20:00",
  sunday_entry_tolerance_min: 5,
  sunday_exit_tolerance_min: 10,
  updated_at: "2026-01-01T00:00:00Z",
};

const SPECIALIST: SpecialistRecord = {
  id: "esp-01",
  full_name: "Lucía Mendoza",
  specialty: "Pestañas",
  rotation_order: 1,
  qr_code: "QR-01",
  phone: "999000101",
  is_active: 1,
};

const SKILLS: SpecialistSkill[] = [
  { id: "sk-1", specialist_id: "esp-01", category_id: "cat-pestanas", service_id: null },
];

const LONG_SERVICE: ServiceRecord = {
  id: "srv-1",
  business_unit: "salon_spa",
  category_id: "cat-pestanas",
  subcategory_id: null,
  name: "Extensiones Clásicas",
  price_cents: 9000,
  duration_minutes: 120,
  commission_type: "percent",
  commission_value: 35,
  sort_order: 1,
  is_active: 1,
};

describe("availability", () => {
  it("rechaza slots cuyo fin excede la hora de cierre del salón", () => {
    const slots = computeHalfHourAvailability({
      dateStr: "2030-06-15", // futuro garantizado (sábado, cierra 21:00)
      selectedServices: [LONG_SERVICE],
      specialists: [SPECIALIST],
      skills: SKILLS,
      blocks: [],
      appointments: [],
      attendanceSettings: SETTINGS,
    });

    const slot1900 = slots.find((s) => s.time === "19:00");
    const slot1930 = slots.find((s) => s.time === "19:30");
    const slot2030 = slots.find((s) => s.time === "20:30");

    expect(slot1900?.isSelectable).toBe(true);
    expect(slot1930?.isSelectable).toBe(false);
    expect(slot2030?.isSelectable).toBe(false);
  });

  it("detecta solapamiento de especialista en ventana horaria", () => {
    const appts: AppointmentRow[] = [
      {
        id: "appt-1",
        appointment_code: "BP-1",
        modality: "cita_whatsapp",
        client_name: "Ana",
        client_phone: "999111222",
        appointment_date: "2030-06-15",
        start_time: "10:00",
        end_time: "11:30",
        total_duration_minutes: 90,
        total_price_cents: 9000,
        advance_amount_cents: 0,
        balance_cents: 9000,
        card_surcharge_cents: 0,
        payment_status: "sin_pago",
        ticket_number: null,
        ticket_issued_at: null,
        status: "programada",
        notes: null,
        created_at: "2030-06-14T10:00:00Z",
        services: [
          {
            id: "asrv-1",
            appointment_id: "appt-1",
            service_id: "srv-1",
            business_unit: "salon_spa",
            category_id: "cat-pestanas",
            category_name: "Pestañas",
            subcategory_id: null,
            subcategory_name: null,
            service_name: "Extensiones",
            service_price_cents: 9000,
            duration_minutes: 90,
            specialist_id: "esp-01",
            specialist_name: "Lucía Mendoza",
            commission_cents: 3150,
            advance_allocated_cents: 0,
            start_time: "10:00",
            end_time: "11:30",
            status: "pendiente",
            released_at: null,
            deletion_requested: 0,
            deletion_reason: null,
          },
        ],
      },
    ];

    expect(isSpecialistBusyInWindow("esp-01", "2030-06-15", 630, 690, appts)).toBe(true);
    expect(isSpecialistBusyInWindow("esp-01", "2030-06-15", 690, 750, appts)).toBe(false);
  });
});
