-- Bel Brows Studio - Migracion 0013: Boton de encendido/apagado para horario de Domingos
-- Por defecto apagado (0) porque actualmente el salon no atiende domingos.

ALTER TABLE attendance_settings
  ADD COLUMN sunday_enabled INTEGER NOT NULL DEFAULT 0 CHECK (sunday_enabled IN (0, 1));
