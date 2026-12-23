-- Endurecimiento post-auditoría: idempotencia, audit_logs, borrado lógico e índices faltantes.

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 0,
  response_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys (created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details_json TEXT,
  ip_address TEXT,
  request_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_action ON audit_logs (user_id, action, created_at DESC);

-- Borrado lógico en servicios de citas y contactos CRM (evita destrucción física de historial)
ALTER TABLE appointment_services ADD COLUMN deleted_at TEXT;
ALTER TABLE crm_contacts ADD COLUMN deleted_at TEXT;

-- Soporte de lease para reclamo atómico de lotes de campaña
ALTER TABLE crm_campaign_recipients ADD COLUMN sending_started_at TEXT;

-- Índices faltantes identificados en Área 02
CREATE INDEX IF NOT EXISTS idx_inv_movements_created
  ON inventory_movements (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_messages_media_key
  ON crm_messages (account_id, media_key)
  WHERE media_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_crm_campaigns_header_media
  ON crm_campaigns (account_id, header_media_key)
  WHERE header_media_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_crm_messages_media_created
  ON crm_messages (account_id, created_at DESC)
  WHERE (media_key IS NOT NULL OR media_id IS NOT NULL) AND media_deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_specialist_skills_cat_unique
  ON specialist_skills (specialist_id, category_id)
  WHERE service_id IS NULL;
