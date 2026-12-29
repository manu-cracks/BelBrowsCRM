export type UserRole = "superadmin" | "admin" | "recepcionista";

export function isAdminRole(role?: string | null): boolean {
  return role === "admin" || role === "superadmin";
}
export type BusinessUnit = "salon_spa" | "micropigmentacion";
export type AppointmentModality = "cita_whatsapp" | "sin_cita";
export type PaymentMethod = "efectivo" | "yape" | "tarjeta" | "mixto";
export type ExpensePaymentMethod = "efectivo" | "yape" | "tarjeta";
export type PaymentStatus = "sin_pago" | "parcial" | "total";
export type AppointmentStatus = "programada" | "en_atencion" | "completada" | "cancelada";
export type AppointmentServiceStatus = "pendiente" | "en_curso" | "completada";
export type ProductUseType = "venta" | "consumo_interno" | "mixto";
export type InventoryMovementType = "INGRESO" | "VENTA" | "CONSUMO_INTERNO" | "AJUSTE";
export type BreakReason = "almuerzo" | "medico" | "personal" | "familiar" | "otros";
export type PeriodType = "diario" | "quincenal" | "mensual" | "anual" | "rango";

export interface SessionUser {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  exp: number;
}

export interface SalonConfig {
  id: number;
  business_name: string;
  reference_advance_cents: number;
  card_surcharge_pct: number;
  updated_at: string;
}

export interface AttendanceSettings {
  id: number;
  weekday_entry_time: string;
  weekday_exit_time: string;
  weekday_entry_tolerance_min: number;
  weekday_exit_tolerance_min: number;
  sunday_entry_time: string;
  sunday_exit_time: string;
  sunday_entry_tolerance_min: number;
  sunday_exit_tolerance_min: number;
  sunday_enabled?: number;
  updated_at: string;
}

export interface BonusSetting {
  day_of_week: number;
  day_name: string;
  bonus_start_time: string;
  is_active: number;
  updated_at: string;
}

export interface ServiceCategory {
  id: string;
  business_unit: BusinessUnit;
  name: string;
  sort_order: number;
  is_active: number;
}

export interface ServiceSubcategory {
  id: string;
  category_id: string;
  name: string;
  sort_order: number;
  is_active: number;
}

export interface ServiceRecord {
  id: string;
  business_unit: BusinessUnit;
  category_id: string;
  category_name?: string;
  subcategory_id: string | null;
  subcategory_name?: string | null;
  name: string;
  price_cents: number;
  duration_minutes: number;
  commission_type: "percent" | "fixed";
  commission_value: number;
  sort_order: number;
  is_active: number;
}

export interface SpecialistRecord {
  id: string;
  full_name: string;
  specialty: string;
  rotation_order: number;
  qr_code: string;
  phone: string | null;
  dni?: string | null;
  email?: string | null;
  photo_url?: string | null;
  is_active: number;
}

export interface SpecialistSkill {
  id: string;
  specialist_id: string;
  category_id: string | null;
  service_id: string | null;
}

export interface SpecialistBlock {
  id: string;
  specialist_id: string;
  specialist_name?: string;
  start_date: string;
  end_date: string;
  reason: string;
  is_active: number;
  created_at: string;
}

export interface AppointmentServiceRow {
  id: string;
  appointment_id: string;
  service_id: string;
  business_unit: BusinessUnit;
  category_id: string;
  category_name: string;
  subcategory_id: string | null;
  subcategory_name: string | null;
  service_name: string;
  service_price_cents: number;
  duration_minutes: number;
  specialist_id: string | null;
  specialist_name: string | null;
  commission_cents: number;
  advance_allocated_cents: number;
  start_time: string;
  end_time: string;
  status: AppointmentServiceStatus;
  released_at: string | null;
  deletion_requested: number;
  deletion_reason: string | null;
}

export interface AppointmentRow {
  id: string;
  appointment_code: string;
  modality: AppointmentModality;
  client_name: string;
  client_phone: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  total_duration_minutes: number;
  total_price_cents: number;
  advance_amount_cents: number;
  balance_cents: number;
  card_surcharge_cents: number;
  payment_status: PaymentStatus;
  ticket_number: string | null;
  ticket_issued_at: string | null;
  status: AppointmentStatus;
  notes: string | null;
  created_at: string;
  services?: AppointmentServiceRow[];
}

export interface ProductRecord {
  id: string;
  name: string;
  barcode: string | null;
  category: string;
  use_type: ProductUseType;
  unit_measure: string;
  price_cents: number;
  commission_cents: number;
  stock: number;
  min_stock: number;
  in_shopping_list: number;
  is_active: number;
  image_url?: string | null;
}

export interface DashboardSummary {
  dateRange: { startDate: string; endDate: string; label: string };
  kpis: {
    appointmentsCount: number;
    confirmedAppointmentsCount: number;
    posSalesCount: number;
    totalIncomeCents: number;
    salonSpaIncomeCents: number;
    micropigmentationIncomeCents: number;
    posIncomeCents: number;
    expensesTotalCents: number;
    expensesCount: number;
    netProfitCents: number;
    cardSurchargeTotalCents: number;
    pendingBalanceCents: number;
    avgTicketCents: number;
  };
  comparison: {
    prevLabel: string;
    prevTotalIncomeCents: number;
    prevExpensesTotalCents: number;
    prevNetProfitCents: number;
    prevConfirmedAppointmentsCount: number;
    incomeDeltaPct: number | null;
    expensesDeltaPct: number | null;
    profitDeltaPct: number | null;
    appointmentsDeltaPct: number | null;
  };
  dailyTrend: Array<{
    date: string;
    label: string;
    incomeCents: number;
    expensesCents: number;
    netCents: number;
  }>;
  upcomingAppointments: Array<{
    id: string;
    appointmentCode: string;
    clientName: string;
    startTime: string;
    endTime: string;
    balanceCents: number;
    paymentStatus: string;
    status: string;
    servicesSummary: string;
    specialistNames: string;
  }>;
  teamToday: Array<{
    specialistId: string;
    fullName: string;
    specialty: string;
    status: "presente" | "tardanza" | "en_permiso" | "salida_emergencia" | "sin_marcar";
    checkIn: string | null;
    checkOut: string | null;
    tardyMinutes: number;
  }>;
  topServices: Array<{
    serviceName: string;
    categoryName: string;
    count: number;
    revenueCents: number;
  }>;
  paymentBreakdown: {
    efectivoCents: number;
    yapeCents: number;
    tarjetaBaseCents: number;
    tarjetaSurchargeCents: number;
    tarjetaTotalCents: number;
    mixtoCount: number;
  };
  salonSpaByCategory: Array<{
    categoryName: string;
    servicesCount: number;
    collectedCents: number;
  }>;
  micropigmentationBySubcategory: Array<{
    subcategoryName: string;
    servicesCount: number;
    collectedCents: number;
  }>;
  specialistRanking: Array<{
    specialistId: string;
    fullName: string;
    specialty: string;
    servicesCount: number;
    servicesRevenueCents: number;
    servicesCommissionCents: number;
    posUnitsSold: number;
    posRevenueCents: number;
    posCommissionCents: number;
    totalCommissionCents: number;
  }>;
  alerts: {
    lowStockProducts: ProductRecord[];
    serviceDeletionRequests: Array<AppointmentServiceRow & { appointment_code: string; client_name: string }>;
    expenseDeletionRequests: Array<{
      id: string;
      expense_date: string;
      category: string;
      description: string;
      amount_cents: number;
      deletion_request_reason: string | null;
    }>;
  };
}
