-- Bell Pro System - Datos Semilla Iniciales
-- Cuentas unicas de acceso: admin (Duena) y recepcionista (Mostrador)

INSERT OR IGNORE INTO users (id, username, full_name, password_hash, role, is_active) VALUES
  ('usr-admin-01', 'admin', 'Dueña Administradora', 'pbkdf2$100000$b868105c61b369a030ac0bc8be0a58cd$94bfa132527bd87791250c032b77aa2fb82536ae0c2e23b06014d78601801187', 'admin', 1),
  ('usr-recep-01', 'recepcion', 'Recepción Mostrador', 'pbkdf2$100000$85943e73eb5a6da0d9afc218d0ef7938$ebde24f546069102ab9fb213226fae167f61d4ca9852f4f4d4e3fb74b81447f1', 'recepcionista', 1);

-- Especialistas de muestra (sin cuentas de login; marcacion por QR)
INSERT OR IGNORE INTO specialists (id, full_name, specialty, rotation_order, qr_code, phone, is_active) VALUES
  ('esp-duena-micro', 'Dueña Especialista (Micropigmentación)', 'Micropigmentación', 0, 'BELLPRO-QR-ESP000', '999000100', 1),
  ('esp-01', 'Lucía Mendoza', 'Pestañas & Limpieza Facial', 1, 'BELLPRO-QR-ESP001', '999000101', 1),
  ('esp-02', 'Camila Rojas', 'Uñas & Depilación', 2, 'BELLPRO-QR-ESP002', '999000102', 1),
  ('esp-03', 'Valeria Quispe', 'Cabellos & Tratamientos', 3, 'BELLPRO-QR-ESP003', '999000103', 1);

-- Catalogo inicial de Servicios (3 niveles, precios en centimos PEN)
INSERT OR IGNORE INTO services (id, business_unit, category_id, subcategory_id, name, price_cents, duration_minutes, commission_type, commission_value, sort_order, is_active) VALUES
  ('srv-pest-01', 'salon_spa', 'cat-pestanas', 'sub-pestanas-ext', 'Extensiones Clásicas Pelo a Pelo', 9000, 90, 'percent', 35, 1, 1),
  ('srv-pest-02', 'salon_spa', 'cat-pestanas', 'sub-pestanas-ext', 'Lifting de Pestañas + Tinte', 6000, 60, 'percent', 35, 2, 1),
  ('srv-fac-01', 'salon_spa', 'cat-limpieza-facial', NULL, 'Limpieza Facial Profunda + Hidratación', 8000, 60, 'percent', 30, 3, 1),
  ('srv-dep-01', 'salon_spa', 'cat-depilacion', NULL, 'Depilación Facial con Hilo / Cera', 3000, 30, 'percent', 40, 4, 1),
  ('srv-unas-01', 'salon_spa', 'cat-unas', 'sub-unas-acrilico', 'Uñas Acrílicas Esculpidas', 8500, 90, 'percent', 40, 5, 1),
  ('srv-unas-02', 'salon_spa', 'cat-unas', 'sub-unas-acrilico', 'Manicure Gel Semi-Permanente', 4500, 45, 'percent', 40, 6, 1),
  ('srv-cab-01', 'salon_spa', 'cat-cabellos', NULL, 'Alisado Orgánico / Laceado', 18000, 120, 'percent', 35, 7, 1),
  ('srv-cab-02', 'salon_spa', 'cat-cabellos', NULL, 'Lavado + Cepillado + Planchado', 4000, 45, 'percent', 40, 8, 1),
  ('srv-mic-01', 'micropigmentacion', 'cat-micropigmentacion', 'sub-micro-cejas', 'Micropigmentación de Cejas (Powder / Microblading)', 35000, 120, 'percent', 0, 9, 1),
  ('srv-mic-02', 'micropigmentacion', 'cat-micropigmentacion', 'sub-micro-labios', 'Micropigmentación / Neutralización de Labios', 38000, 120, 'percent', 0, 10, 1),
  ('srv-mic-03', 'micropigmentacion', 'cat-micropigmentacion', 'sub-micro-ojos', 'Micropigmentación Delineado de Ojos', 30000, 90, 'percent', 0, 11, 1);

-- Habilidades iniciales (para filtrar disponibilidad)
INSERT OR IGNORE INTO specialist_skills (id, specialist_id, category_id, service_id) VALUES
  ('sk-01', 'esp-duena-micro', 'cat-micropigmentacion', NULL),
  ('sk-02', 'esp-01', 'cat-pestanas', NULL),
  ('sk-03', 'esp-01', 'cat-limpieza-facial', NULL),
  ('sk-04', 'esp-02', 'cat-unas', NULL),
  ('sk-05', 'esp-02', 'cat-depilacion', NULL),
  ('sk-06', 'esp-03', 'cat-cabellos', NULL);

-- Productos e insumos iniciales con codigos de barras y stock minimo = 2
INSERT OR IGNORE INTO products (id, name, barcode, category, use_type, unit_measure, price_cents, commission_cents, stock, min_stock, is_active) VALUES
  ('prd-01', 'Sérum Fortalecedor de Pestañas 5ml', '7750001000011', 'Pestañas', 'venta', 'frasco', 5500, 500, 10, 2, 1),
  ('prd-02', 'Aceite Regenerador de Cutícula', '7750001000028', 'Uñas', 'mixto', 'frasco', 2800, 300, 8, 2, 1),
  ('prd-03', 'Shampoo Post-Laceado Sin Sal 300ml', '7750001000035', 'Cabellos', 'venta', 'frasco', 6500, 600, 6, 2, 1),
  ('prd-04', 'Adhesivo Profesional Pestañas (Cabina)', '7750001000042', 'Insumos Cabina', 'consumo_interno', 'frasco', 0, 0, 2, 2, 1);
