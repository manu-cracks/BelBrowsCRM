-- Optimización para temporada alta (100-200 citas/día): índice parcial para chequeo rápido de solapamiento de especialistas.

CREATE INDEX IF NOT EXISTS idx_appt_services_active_overlap
  ON appointment_services (specialist_id, appointment_id, start_time, end_time)
  WHERE deleted_at IS NULL AND released_at IS NULL AND status != 'completada';
