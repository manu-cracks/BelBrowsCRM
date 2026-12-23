-- Migración histórica de contraseñas iniciales. Rotar inmediatamente en producción vía /api/auth/change-password.
UPDATE users
SET password_hash = 'pbkdf2$100000$b868105c61b369a030ac0bc8be0a58cd$94bfa132527bd87791250c032b77aa2fb82536ae0c2e23b06014d78601801187',
    updated_at = datetime('now')
WHERE id = 'usr-admin-01';

UPDATE users
SET password_hash = 'pbkdf2$100000$85943e73eb5a6da0d9afc218d0ef7938$ebde24f546069102ab9fb213226fae167f61d4ca9852f4f4d4e3fb74b81447f1',
    updated_at = datetime('now')
WHERE id = 'usr-recep-01';
