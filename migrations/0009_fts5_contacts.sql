-- Búsqueda de texto completo (FTS5) para contactos CRM (evita escaneos completos en tablas grandes).

CREATE VIRTUAL TABLE IF NOT EXISTS crm_contacts_fts USING fts5(
  contact_id UNINDEXED,
  account_id UNINDEXED,
  name,
  phone,
  email,
  company,
  tokenize = 'unicode61 remove_diacritics 2'
);

-- Poblar índice FTS5 con contactos activos existentes
DELETE FROM crm_contacts_fts;
INSERT INTO crm_contacts_fts (contact_id, account_id, name, phone, email, company)
SELECT id, account_id, coalesce(name, ''), phone, coalesce(email, ''), coalesce(company, '')
FROM crm_contacts
WHERE deleted_at IS NULL;

-- Triggers de sincronización automática
CREATE TRIGGER IF NOT EXISTS trg_crm_contacts_fts_insert
AFTER INSERT ON crm_contacts
WHEN NEW.deleted_at IS NULL
BEGIN
  INSERT INTO crm_contacts_fts (contact_id, account_id, name, phone, email, company)
  VALUES (NEW.id, NEW.account_id, coalesce(NEW.name, ''), NEW.phone, coalesce(NEW.email, ''), coalesce(NEW.company, ''));
END;

CREATE TRIGGER IF NOT EXISTS trg_crm_contacts_fts_update
AFTER UPDATE ON crm_contacts
BEGIN
  DELETE FROM crm_contacts_fts WHERE contact_id = OLD.id;
  INSERT INTO crm_contacts_fts (contact_id, account_id, name, phone, email, company)
  SELECT NEW.id, NEW.account_id, coalesce(NEW.name, ''), NEW.phone, coalesce(NEW.email, ''), coalesce(NEW.company, '')
  WHERE NEW.deleted_at IS NULL;
END;

CREATE TRIGGER IF NOT EXISTS trg_crm_contacts_fts_delete
AFTER DELETE ON crm_contacts
BEGIN
  DELETE FROM crm_contacts_fts WHERE contact_id = OLD.id;
END;
