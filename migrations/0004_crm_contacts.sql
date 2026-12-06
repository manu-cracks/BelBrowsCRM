-- CRM etapa 1: contactos, etiquetas y notas.
-- account_id identifica al salon (inquilino unico: 'belbros').

CREATE TABLE IF NOT EXISTS crm_contacts (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  phone TEXT NOT NULL CHECK (length(phone) BETWEEN 8 AND 15 AND phone NOT GLOB '*[^0-9]*'),
  name TEXT,
  email TEXT,
  company TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (account_id, phone),
  UNIQUE (account_id, id)
);

CREATE TABLE IF NOT EXISTS crm_tags (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  color TEXT NOT NULL DEFAULT '#4b2e52',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (account_id, name),
  UNIQUE (account_id, id)
);

-- Las claves foraneas compuestas impiden cruzar datos entre cuentas.
CREATE TABLE IF NOT EXISTS crm_contact_tags (
  account_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (contact_id, tag_id),
  FOREIGN KEY (account_id, contact_id) REFERENCES crm_contacts(account_id, id) ON DELETE CASCADE,
  FOREIGN KEY (account_id, tag_id) REFERENCES crm_tags(account_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crm_contact_notes (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  note_text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (account_id, contact_id) REFERENCES crm_contacts(account_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_crm_contacts_recent ON crm_contacts (account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_crm_contact_tags_tag ON crm_contact_tags (account_id, tag_id);
CREATE INDEX IF NOT EXISTS idx_crm_notes_contact ON crm_contact_notes (account_id, contact_id, created_at);

-- Cada cita nueva crea su contacto si no existe. Celular peruano (9 digitos) recibe el prefijo 51.
-- OR IGNORE: un telefono repetido o invalido nunca bloquea el registro de la cita.
CREATE TRIGGER IF NOT EXISTS trg_crm_contact_from_appointment
AFTER INSERT ON appointments
BEGIN
  INSERT OR IGNORE INTO crm_contacts (id, account_id, phone, name, created_by)
  SELECT lower(hex(randomblob(16))), 'belbros',
         CASE WHEN length(p) = 9 AND substr(p, 1, 1) = '9' THEN '51' || p ELSE p END,
         NEW.client_name, NEW.created_by
  FROM (SELECT replace(replace(replace(replace(replace(replace(NEW.client_phone,' ',''),'-',''),'+',''),'(',''),')',''),'.','') AS p);
END;

-- Contactos de las citas ya registradas (la mas reciente aporta el nombre).
INSERT OR IGNORE INTO crm_contacts (id, account_id, phone, name, created_by)
SELECT lower(hex(randomblob(16))), 'belbros',
       CASE WHEN length(p) = 9 AND substr(p, 1, 1) = '9' THEN '51' || p ELSE p END,
       client_name, created_by
FROM (
  SELECT replace(replace(replace(replace(replace(replace(client_phone,' ',''),'-',''),'+',''),'(',''),')',''),'.','') AS p,
         client_name, created_by, created_at
  FROM appointments
)
ORDER BY created_at DESC;
