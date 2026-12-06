-- Bell Pro System - Esquema Inicial D1 (SQLite)
-- Moneda: Soles Peruanos (PEN) en centimos | Zona Horaria: America/Lima (UTC-5)

-- ============================================================================
-- 1. SEGURIDAD, USUARIOS Y CONFIGURACION GLOBAL
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'recepcionista')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS salon_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  business_name TEXT NOT NULL DEFAULT 'Bell Pro System',
  reference_advance_cents INTEGER NOT NULL DEFAULT 1000 CHECK (reference_advance_cents >= 0),
  card_surcharge_pct REAL NOT NULL DEFAULT 3.0 CHECK (card_surcharge_pct >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS attendance_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  weekday_entry_time TEXT NOT NULL DEFAULT '09:00',
  weekday_exit_time TEXT NOT NULL DEFAULT '21:00',
  weekday_entry_tolerance_min INTEGER NOT NULL DEFAULT 5 CHECK (weekday_entry_tolerance_min >= 0),
  weekday_exit_tolerance_min INTEGER NOT NULL DEFAULT 10 CHECK (weekday_exit_tolerance_min >= 0),
  sunday_entry_time TEXT NOT NULL DEFAULT '10:00',
  sunday_exit_time TEXT NOT NULL DEFAULT '20:00',
  sunday_entry_tolerance_min INTEGER NOT NULL DEFAULT 5 CHECK (sunday_entry_tolerance_min >= 0),
  sunday_exit_tolerance_min INTEGER NOT NULL DEFAULT 10 CHECK (sunday_exit_tolerance_min >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bonus_settings (
  day_of_week INTEGER PRIMARY KEY CHECK (day_of_week BETWEEN 0 AND 6),
  day_name TEXT NOT NULL,
  bonus_start_time TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 2. CATALOGO JERARQUICO (3 NIVELES) Y ESPECIALISTAS
-- ============================================================================

CREATE TABLE IF NOT EXISTS service_categories (
  id TEXT PRIMARY KEY,
  business_unit TEXT NOT NULL CHECK (business_unit IN ('salon_spa', 'micropigmentacion')),
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  UNIQUE (business_unit, name)
);

CREATE TABLE IF NOT EXISTS service_subcategories (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  UNIQUE (category_id, name)
);

CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  business_unit TEXT NOT NULL CHECK (business_unit IN ('salon_spa', 'micropigmentacion')),
  category_id TEXT NOT NULL REFERENCES service_categories(id),
  subcategory_id TEXT REFERENCES service_subcategories(id),
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed')),
  commission_value INTEGER NOT NULL DEFAULT 0 CHECK (commission_value >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS specialists (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  specialty TEXT NOT NULL,
  rotation_order INTEGER NOT NULL DEFAULT 0,
  qr_code TEXT NOT NULL UNIQUE,
  phone TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS specialist_skills (
  id TEXT PRIMARY KEY,
  specialist_id TEXT NOT NULL REFERENCES specialists(id) ON DELETE CASCADE,
  category_id TEXT REFERENCES service_categories(id) ON DELETE CASCADE,
  service_id TEXT REFERENCES services(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (specialist_id, category_id, service_id)
);

CREATE TABLE IF NOT EXISTS specialist_blocks (
  id TEXT PRIMARY KEY,
  specialist_id TEXT NOT NULL REFERENCES specialists(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 3. AGENDA, CITAS, SERVICIOS POR CITA Y COBROS
-- ============================================================================

CREATE TABLE IF NOT EXISTS ticket_sequences (
  seq_name TEXT PRIMARY KEY,
  current_val INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  appointment_code TEXT NOT NULL UNIQUE,
  modality TEXT NOT NULL CHECK (modality IN ('cita_whatsapp', 'sin_cita')),
  client_name TEXT NOT NULL,
  client_phone TEXT NOT NULL,
  appointment_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  total_duration_minutes INTEGER NOT NULL CHECK (total_duration_minutes > 0),
  total_price_cents INTEGER NOT NULL CHECK (total_price_cents >= 0),
  advance_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (advance_amount_cents >= 0),
  balance_cents INTEGER NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  card_surcharge_cents INTEGER NOT NULL DEFAULT 0 CHECK (card_surcharge_cents >= 0),
  payment_status TEXT NOT NULL DEFAULT 'sin_pago' CHECK (payment_status IN ('sin_pago', 'parcial', 'total')),
  ticket_number TEXT UNIQUE,
  ticket_issued_at TEXT,
  status TEXT NOT NULL DEFAULT 'programada' CHECK (status IN ('programada', 'en_atencion', 'completada', 'cancelada')),
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS appointment_services (
  id TEXT PRIMARY KEY,
  appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  service_id TEXT NOT NULL REFERENCES services(id),
  business_unit TEXT NOT NULL CHECK (business_unit IN ('salon_spa', 'micropigmentacion')),
  category_id TEXT NOT NULL,
  category_name TEXT NOT NULL,
  subcategory_id TEXT,
  subcategory_name TEXT,
  service_name TEXT NOT NULL,
  service_price_cents INTEGER NOT NULL CHECK (service_price_cents >= 0),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  specialist_id TEXT REFERENCES specialists(id),
  specialist_name TEXT,
  commission_cents INTEGER NOT NULL DEFAULT 0 CHECK (commission_cents >= 0),
  advance_allocated_cents INTEGER NOT NULL DEFAULT 0 CHECK (advance_allocated_cents >= 0),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_curso', 'completada')),
  released_at TEXT,
  deletion_requested INTEGER NOT NULL DEFAULT 0 CHECK (deletion_requested IN (0, 1)),
  deletion_reason TEXT,
  deletion_requested_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS appointment_payments (
  id TEXT PRIMARY KEY,
  appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('efectivo', 'yape', 'tarjeta', 'mixto')),
  base_amount_cents INTEGER NOT NULL CHECK (base_amount_cents >= 0),
  card_surcharge_cents INTEGER NOT NULL DEFAULT 0 CHECK (card_surcharge_cents >= 0),
  total_charged_cents INTEGER NOT NULL CHECK (total_charged_cents >= 0),
  cash_cents INTEGER NOT NULL DEFAULT 0 CHECK (cash_cents >= 0),
  yape_cents INTEGER NOT NULL DEFAULT 0 CHECK (yape_cents >= 0),
  card_cents INTEGER NOT NULL DEFAULT 0 CHECK (card_cents >= 0),
  payment_type TEXT NOT NULL DEFAULT 'adelanto' CHECK (payment_type IN ('adelanto', 'saldo', 'completo', 'extorno')),
  notes TEXT,
  registered_by TEXT REFERENCES users(id),
  paid_at TEXT NOT NULL,
  paid_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'anulado')),
  void_reason TEXT,
  voided_by TEXT REFERENCES users(id),
  voided_at TEXT
);

-- ============================================================================
-- 4. POS, INVENTARIO Y ALERTA ANTI-OLVIDO
-- ============================================================================

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  barcode TEXT UNIQUE,
  category TEXT NOT NULL,
  use_type TEXT NOT NULL DEFAULT 'venta' CHECK (use_type IN ('venta', 'consumo_interno', 'mixto')),
  unit_measure TEXT NOT NULL DEFAULT 'unidad',
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  commission_cents INTEGER NOT NULL DEFAULT 0 CHECK (commission_cents >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 2 CHECK (min_stock >= 0),
  in_shopping_list INTEGER NOT NULL DEFAULT 0 CHECK (in_shopping_list IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('INGRESO', 'VENTA', 'CONSUMO_INTERNO', 'AJUSTE')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  specialist_id TEXT REFERENCES specialists(id),
  area_destination TEXT,
  reference_code TEXT,
  notes TEXT,
  registered_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pos_sales (
  id TEXT PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  client_name TEXT NOT NULL DEFAULT 'Clienta Mostrador',
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  net_total_cents INTEGER NOT NULL CHECK (net_total_cents >= 0),
  card_surcharge_cents INTEGER NOT NULL DEFAULT 0 CHECK (card_surcharge_cents >= 0),
  total_charged_cents INTEGER NOT NULL CHECK (total_charged_cents >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('efectivo', 'yape', 'tarjeta', 'mixto')),
  cash_cents INTEGER NOT NULL DEFAULT 0 CHECK (cash_cents >= 0),
  yape_cents INTEGER NOT NULL DEFAULT 0 CHECK (yape_cents >= 0),
  card_cents INTEGER NOT NULL DEFAULT 0 CHECK (card_cents >= 0),
  registered_by TEXT REFERENCES users(id),
  sale_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pos_sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES pos_sales(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  specialist_id TEXT REFERENCES specialists(id),
  specialist_name TEXT,
  commission_cents INTEGER NOT NULL DEFAULT 0 CHECK (commission_cents >= 0)
);

-- ============================================================================
-- 5. EGRESOS Y ASISTENCIA QR
-- ============================================================================

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  expense_date TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('efectivo', 'yape', 'tarjeta', 'transferencia')),
  status TEXT NOT NULL DEFAULT 'ACTIVO' CHECK (status IN ('ACTIVO', 'ANULADO')),
  deletion_requested INTEGER NOT NULL DEFAULT 0 CHECK (deletion_requested IN (0, 1)),
  deletion_request_reason TEXT,
  deletion_requested_by TEXT REFERENCES users(id),
  void_reason TEXT,
  registered_by TEXT REFERENCES users(id),
  voided_by TEXT REFERENCES users(id),
  voided_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendances (
  id TEXT PRIMARY KEY,
  specialist_id TEXT NOT NULL REFERENCES specialists(id),
  work_date TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT,
  status TEXT NOT NULL DEFAULT 'presente' CHECK (status IN ('presente', 'tardanza', 'en_permiso', 'salida_emergencia', 'falta')),
  tardy_minutes INTEGER NOT NULL DEFAULT 0 CHECK (tardy_minutes >= 0),
  absence_minutes INTEGER NOT NULL DEFAULT 0 CHECK (absence_minutes >= 0),
  owed_minutes INTEGER NOT NULL DEFAULT 0 CHECK (owed_minutes >= 0),
  overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
  exit_type TEXT CHECK (exit_type IN ('definitiva', 'emergencia') OR exit_type IS NULL),
  exit_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (specialist_id, work_date)
);

CREATE TABLE IF NOT EXISTS attendance_breaks (
  id TEXT PRIMARY KEY,
  attendance_id TEXT NOT NULL REFERENCES attendances(id) ON DELETE CASCADE,
  specialist_id TEXT NOT NULL REFERENCES specialists(id),
  reason TEXT NOT NULL CHECK (reason IN ('almuerzo', 'medico', 'personal', 'familiar', 'otros')),
  start_time TEXT NOT NULL,
  end_time TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0),
  created_at TEXT NOT NULL
);

-- ============================================================================
-- 6. INDICES COMPUESTOS DE ALTO RENDIMIENTO
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_services_hierarchy ON services (business_unit, is_active, category_id, subcategory_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_specialists_active_rot ON specialists (is_active, rotation_order);
CREATE INDEX IF NOT EXISTS idx_blocks_specialist_dates ON specialist_blocks (specialist_id, is_active, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_appointments_date_status ON appointments (appointment_date, status, start_time);
CREATE INDEX IF NOT EXISTS idx_appt_services_appt ON appointment_services (appointment_id);
CREATE INDEX IF NOT EXISTS idx_appt_services_spec_status ON appointment_services (specialist_id, status, released_at);
CREATE INDEX IF NOT EXISTS idx_appt_services_unit_cat ON appointment_services (business_unit, category_id, subcategory_id);
CREATE INDEX IF NOT EXISTS idx_appt_services_del_req ON appointment_services (deletion_requested);
CREATE INDEX IF NOT EXISTS idx_appt_payments_date_status ON appointment_payments (paid_date, status, payment_method);
CREATE INDEX IF NOT EXISTS idx_appt_payments_appt ON appointment_payments (appointment_id, status);
CREATE INDEX IF NOT EXISTS idx_products_active_shopping ON products (is_active, in_shopping_list, stock);
CREATE INDEX IF NOT EXISTS idx_inv_movements_prod_date ON inventory_movements (product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pos_sales_date_method ON pos_sales (sale_date, payment_method);
CREATE INDEX IF NOT EXISTS idx_pos_sale_items_sale ON pos_sale_items (sale_id);
CREATE INDEX IF NOT EXISTS idx_pos_sale_items_spec ON pos_sale_items (specialist_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date_status ON expenses (expense_date, status);
CREATE INDEX IF NOT EXISTS idx_expenses_del_req ON expenses (deletion_requested, status);
CREATE INDEX IF NOT EXISTS idx_attendances_date_spec ON attendances (work_date, specialist_id);
CREATE INDEX IF NOT EXISTS idx_breaks_att_open ON attendance_breaks (attendance_id, end_time);

-- ============================================================================
-- 7. TRIGGERS SQL AUTOMATICOS
-- ============================================================================

-- Trigger Anti-Olvido: activa lista_compras cuando stock <= min_stock, y limpia cuando stock > min_stock
CREATE TRIGGER IF NOT EXISTS trg_control_stock_minimo_insert
AFTER INSERT ON products
BEGIN
  UPDATE products
  SET in_shopping_list = CASE
    WHEN NEW.is_active = 1 AND NEW.stock <= NEW.min_stock THEN 1
    ELSE 0
  END
  WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_control_stock_minimo_update
AFTER UPDATE OF stock, min_stock, is_active ON products
BEGIN
  UPDATE products
  SET
    in_shopping_list = CASE
      WHEN NEW.is_active = 1 AND NEW.stock <= NEW.min_stock THEN 1
      ELSE 0
    END,
    updated_at = datetime('now')
  WHERE id = NEW.id;
END;

-- Trigger de Inmutabilidad del Ticket Correlativo en Citas
CREATE TRIGGER IF NOT EXISTS trg_immutable_appointment_ticket
BEFORE UPDATE ON appointments
WHEN OLD.ticket_number IS NOT NULL AND (
  NEW.ticket_number IS NULL
  OR NEW.ticket_number != OLD.ticket_number
  OR NEW.ticket_issued_at IS NULL
  OR NEW.ticket_issued_at != OLD.ticket_issued_at
)
BEGIN
  SELECT RAISE(ABORT, 'El numero y fecha de ticket de cita son inmutables.');
END;

-- ============================================================================
-- 8. DATOS MAESTROS BASE (CONFIGURACION Y ESTRUCTURA DE 3 NIVELES)
-- ============================================================================

INSERT OR IGNORE INTO salon_config (id, business_name, reference_advance_cents, card_surcharge_pct)
VALUES (1, 'Bell Pro System', 1000, 3.0);

INSERT OR IGNORE INTO attendance_settings (
  id,
  weekday_entry_time, weekday_exit_time, weekday_entry_tolerance_min, weekday_exit_tolerance_min,
  sunday_entry_time, sunday_exit_time, sunday_entry_tolerance_min, sunday_exit_tolerance_min
) VALUES (1, '09:00', '21:00', 5, 10, '10:00', '20:00', 5, 10);

INSERT OR IGNORE INTO bonus_settings (day_of_week, day_name, bonus_start_time, is_active) VALUES
  (0, 'Domingo', '20:10', 1),
  (1, 'Lunes', '21:10', 1),
  (2, 'Martes', '21:10', 1),
  (3, 'Miércoles', '21:10', 1),
  (4, 'Jueves', '21:10', 1),
  (5, 'Viernes', '21:10', 1),
  (6, 'Sábado', '21:10', 1);

INSERT OR IGNORE INTO ticket_sequences (seq_name, current_val) VALUES
  ('appointment_ticket', 0),
  ('pos_ticket', 0);

-- Nivel 2: Categorias Principales Obligatorias
INSERT OR IGNORE INTO service_categories (id, business_unit, name, sort_order, is_active) VALUES
  ('cat-pestanas', 'salon_spa', 'Pestañas', 1, 1),
  ('cat-limpieza-facial', 'salon_spa', 'Limpieza Facial', 2, 1),
  ('cat-depilacion', 'salon_spa', 'Depilación', 3, 1),
  ('cat-unas', 'salon_spa', 'Uñas', 4, 1),
  ('cat-cabellos', 'salon_spa', 'Cabellos', 5, 1),
  ('cat-micropigmentacion', 'micropigmentacion', 'Micropigmentación', 6, 1);

-- Nivel 3: Subcategorias Obligatorias de Micropigmentacion + Opcionales de Salon/Spa
INSERT OR IGNORE INTO service_subcategories (id, category_id, name, sort_order, is_active) VALUES
  ('sub-micro-cejas', 'cat-micropigmentacion', 'Micropigmentación de Cejas', 1, 1),
  ('sub-micro-labios', 'cat-micropigmentacion', 'Micropigmentación de Labios', 2, 1),
  ('sub-micro-ojos', 'cat-micropigmentacion', 'Micropigmentación de Ojos', 3, 1),
  ('sub-pestanas-ext', 'cat-pestanas', 'Extensiones y Lifting', 1, 1),
  ('sub-unas-acrilico', 'cat-unas', 'Acrílicas y Gel', 1, 1);
