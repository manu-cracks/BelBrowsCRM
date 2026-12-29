-- Bel Brows Studio - Migracion 0012: Campos de ficha de perfil para especialistas (DNI y Correo)
-- 100% aditiva y segura: no altera llaves foraneas ni datos existentes.

ALTER TABLE specialists ADD COLUMN dni TEXT;
ALTER TABLE specialists ADD COLUMN email TEXT;
