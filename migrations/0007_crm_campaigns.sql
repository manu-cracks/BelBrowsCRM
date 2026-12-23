-- CRM etapa 4: plantillas de Meta, campañas masivas por etiqueta y opt-out de promociones.

ALTER TABLE crm_contacts ADD COLUMN opt_out_at TEXT;

CREATE TABLE IF NOT EXISTS crm_campaigns (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  name TEXT NOT NULL,
  template_name TEXT NOT NULL,
  template_language TEXT NOT NULL,
  template_category TEXT,
  header_type TEXT,
  header_media_key TEXT,
  header_media_mime TEXT,
  header_media_filename TEXT,
  body_text TEXT NOT NULL,
  body_params_json TEXT NOT NULL DEFAULT '[]',
  target_tag_id TEXT,
  target_scope TEXT NOT NULL DEFAULT 'saved' CHECK (target_scope IN ('saved','all','tag')),
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('draft','running','completed','failed')),
  total_recipients INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS crm_campaign_recipients (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  contact_name TEXT,
  message_id TEXT,
  wa_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  error_text TEXT,
  sent_at TEXT,
  UNIQUE (campaign_id, contact_id),
  FOREIGN KEY (campaign_id) REFERENCES crm_campaigns(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id, contact_id) REFERENCES crm_contacts(account_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_crm_campaigns_recent
  ON crm_campaigns (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_campaign_recipients_lookup
  ON crm_campaign_recipients (account_id, campaign_id, status);
