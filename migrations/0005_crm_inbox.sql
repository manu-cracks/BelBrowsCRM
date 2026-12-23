-- CRM etapa 2: conexion de WhatsApp, conversaciones y mensajes.

CREATE TABLE IF NOT EXISTS crm_whatsapp_config (
  account_id TEXT PRIMARY KEY,
  phone_number_id TEXT NOT NULL UNIQUE,
  waba_id TEXT NOT NULL,
  access_token TEXT NOT NULL,  -- cifrado AES-GCM
  verify_token TEXT NOT NULL,  -- cifrado AES-GCM
  display_phone_number TEXT,
  verified_name TEXT,
  registered_at TEXT,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS crm_conversations (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','closed')),
  last_message_text TEXT,
  last_message_at TEXT,
  last_inbound_at TEXT,  -- abre la ventana de 24 h de WhatsApp
  unread_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (account_id, contact_id),
  UNIQUE (account_id, id),
  FOREIGN KEY (account_id, contact_id) REFERENCES crm_contacts(account_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_messages (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  sender_type TEXT NOT NULL CHECK (sender_type IN ('customer','agent','bot')),
  sender_id TEXT REFERENCES users(id),
  content_type TEXT NOT NULL DEFAULT 'text',
  content_text TEXT,
  media_id TEXT,  -- id de Meta; la descarga llega en la etapa 3
  wa_message_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('received','sending','sent','delivered','read','failed')),
  error_text TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (account_id, wa_message_id),
  FOREIGN KEY (account_id, conversation_id) REFERENCES crm_conversations(account_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_crm_conversations_recent ON crm_conversations (account_id, last_message_at);
CREATE INDEX IF NOT EXISTS idx_crm_messages_thread ON crm_messages (account_id, conversation_id, created_at);
