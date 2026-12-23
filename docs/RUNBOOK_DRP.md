# Runbook Operativo, Backups y Recuperación ante Desastres (DRP)

## 1. Secrets Obligatorios en Cloudflare Workers
Configurar antes de cualquier despliegue:
```bash
npx wrangler secret put SESSION_SECRET   # >= 32 caracteres aleatorios
npx wrangler secret put ENCRYPTION_KEY   # 64 caracteres hexadecimales (AES-256-GCM)
npx wrangler secret put META_APP_SECRET  # App Secret de Meta WhatsApp
```

## 2. Rotación de Contraseñas Iniciales
Las cuentas semilla iniciales deben rotarse inmediatamente usando:
`POST /api/auth/change-password` con `{ "currentPassword": "...", "newPassword": "..." }` (mín. 10 caracteres).

## 3. Flujo de Trabajo, Migraciones D1 y CI/CD
- **Regla estricta:** Nunca modificar migraciones ya aplicadas (`0001`–`0007`). Todo cambio de esquema se agrega en un nuevo archivo secuencial en `migrations/` (ej. `0008_audit_hardening.sql`).
- **Cambios compatibles (nuevas tablas/columnas/índices):** Se aplica primero la migración y luego se despliega el Worker.
- **Renombrar/eliminar columnas:** Hacerlo en múltiples etapas (expand → migrate → contract) porque un rollback del Worker no revierte cambios de datos.
- **Prueba local de migraciones antes de abrir PR:**
```bash
npm run migrate:local
```
- **Despliegue automático al fusionar PR en `main` (`.github/workflows/ci.yml`):**
  1. En PR: corre `npm run lint`, `npm test` y `npm run build` (no toca producción).
  2. Al hacer merge a `main`: ejecuta `npm run build:cf`, luego `npx wrangler d1 migrations apply bell-pro-db --remote` y finalmente `npx cf deploy --prebuilt`.
  3. Requiere configurar en **GitHub Repository Secrets**:
     - `CLOUDFLARE_API_TOKEN` (con permisos de **Workers Scripts: Edit** y **D1: Edit**)
     - `CLOUDFLARE_ACCOUNT_ID` (ID de la cuenta Cloudflare de producción)

## 4. Respaldos y Recuperación (D1 Time Travel + Exportación)
- **D1 Time Travel:** Cloudflare D1 retiene historial de restauración punto en el tiempo (30 días en plan pago).
- **Backup manual/programado:**
```bash
npx wrangler d1 export bell-pro-db --remote --output=backup-$(date +%Y%m%d).sql
```
- **Restauración rápida:**
```bash
npx wrangler d1 time-travel restore bell-pro-db --timestamp="YYYY-MM-DDTHH:MM:SSZ"
```

## 5. Rollback de Emergencia (< 2 minutos)
Si un despliegue introduce errores 5xx o regresiones:
```bash
npx wrangler deployments list
npx wrangler rollback
```

## 6. Monitoreo y Salud
- Endpoint de salud sintética: `GET /api/health` (verifica conectividad real a D1, devuelve `200 ok` o `503 degraded`).
- Configurar alerta de uptime sobre `/api/health` y alerta de tasa de errores 5xx en Cloudflare Workers Observability.
