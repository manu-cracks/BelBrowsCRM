-- Bel Brows Studio - Migracion 0011: Rol Superadmin + Credenciales Corporativas Bel Brows
-- 1) Amplia el CHECK de users.role para permitir ('superadmin', 'admin', 'recepcionista')
--    preservando todos los IDs existentes para no romper llaves foraneas.
-- 2) Actualiza los correos y hashes PBKDF2-SHA256 (100,000 iteraciones) de Admin y Recepcion.
-- 3) Crea la cuenta central de desarrolladores: superadmin@belbrows.pe

PRAGMA defer_foreign_keys = ON;
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS users_new (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin', 'recepcionista')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO users_new (id, username, full_name, password_hash, role, is_active, created_at, updated_at)
SELECT id, username, full_name, password_hash, role, is_active, created_at, updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

PRAGMA defer_foreign_keys = OFF;
PRAGMA foreign_keys = ON;

-- Actualizar cuenta Dueña / Administradora
UPDATE users
SET
  username = 'admin@belbrows.pe',
  full_name = 'Dueña Administradora',
  password_hash = 'pbkdf2$100000$67b4e5d283ccee92831c54e79d3aeca2$8a2ace4312363609976c69d8900f0a26f66c8ffeea483c9f2b06c51fc03c1465',
  is_active = 1,
  updated_at = datetime('now')
WHERE role = 'admin';

-- Actualizar cuenta Recepción Mostrador
UPDATE users
SET
  username = 'recepcion@belbrows.pe',
  full_name = 'Recepción Bel Brows',
  password_hash = 'pbkdf2$100000$5706182e480782c80004de969e610e19$df2e884edcb45685726fd5c8ea8512fbaf788171e5888ff6a061337c7e2babdf',
  is_active = 1,
  updated_at = datetime('now')
WHERE role = 'recepcionista';

-- Crear cuenta Superadmin (Desarrolladores / Control Total)
INSERT INTO users (id, username, full_name, password_hash, role, is_active, created_at, updated_at)
VALUES (
  'usr-superadmin-01',
  'superadmin@belbrows.pe',
  'Superadmin Bel Brows',
  'pbkdf2$100000$6db3520cc8b516bc308bb3b840849d6b$28873f9bd9a96d5f0e454b3d35b6986eb4c6e6ee62475d2c932a6d477c939ce9',
  'superadmin',
  1,
  datetime('now'),
  datetime('now')
)
ON CONFLICT(id) DO UPDATE SET
  username = excluded.username,
  full_name = excluded.full_name,
  password_hash = excluded.password_hash,
  role = 'superadmin',
  is_active = 1,
  updated_at = datetime('now');
