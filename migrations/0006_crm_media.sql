-- CRM etapa 3: multimedia en Cloudflare R2 y gestion de borrado desde el panel admin.

ALTER TABLE crm_messages ADD COLUMN media_key TEXT;
ALTER TABLE crm_messages ADD COLUMN media_mime TEXT;
ALTER TABLE crm_messages ADD COLUMN media_filename TEXT;
ALTER TABLE crm_messages ADD COLUMN media_size INTEGER;
ALTER TABLE crm_messages ADD COLUMN media_deleted_at TEXT;

CREATE INDEX IF NOT EXISTS idx_crm_messages_media
  ON crm_messages (account_id, conversation_id, created_at)
  WHERE media_id IS NOT NULL OR media_key IS NOT NULL;
