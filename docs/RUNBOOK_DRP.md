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

## 3. Migraciones D1
Aplicar nuevas migraciones primero en staging y luego en producción:
```bash
npx wrangler d1 migrations apply bell-pro-db --remote
```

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
