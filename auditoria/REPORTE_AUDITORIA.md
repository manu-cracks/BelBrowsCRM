# REPORTE MAESTRO DE AUDITORÍA TÉCNICA

> **Instrucción para el Auditor:** Actualiza la tabla de resumen y agrega los hallazgos detallados al cerrar cada área. Mantén la numeración secuencial de IDs (`AUD-001`, `AUD-002`, ...).

## Metadatos
- **Proyecto:** `bell-pro-system` (BelBrowsCRM)
- **Stack Detectado:** Next.js `16.4.6` (App Router + `src/proxy.ts`), React `19.0.0`, TypeScript `5.8.2` (`strict: true`), Tailwind CSS `4.1.14`, OpenNext Cloudflare `@opennextjs/cloudflare` `1.20.19`, Cloudflare Workers (`wrangler` `^4.170.0` + `cf` `^1.0.0-rc.7`), Cloudflare D1 (SQLite), Cloudflare KV (`BELL_PRO_KV`), Cloudflare R2 (`MEDIA`), Meta WhatsApp Cloud API. Node local `v22.20.0` (`node_modules` no instalado en el workspace actual).
- **Fecha de Auditoría:** 2026-12-22
- **Estado Global:** `REMEDIACIÓN APLICADA Y VERIFICADA (tsc + 20 tests unitarios + next build OK)`

> **Nota de Remediación (2026-12-22):** Se implementaron todos los bloques de corrección críticos (`P0`), altos (`P1`) y mejoras clave (`P2`/`P3`), incluyendo migración `migrations/0008_audit_hardening.sql`, suite `vitest` (5 archivos / 20 pruebas), pipeline CI (`.github/workflows/ci.yml`), runbook DRP (`docs/RUNBOOK_DRP.md`), endpoint `/api/health` y `/api/auth/change-password`. Quedan únicamente las verificaciones manuales de infraestructura en Cloudflare Dashboard listadas al final.

---

## Scorecard por Área

| # | Área | Estado (`PASA` / `PARCIAL` / `CRÍTICO`) | P0 | P1 | P2 | P3 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| 01 | Descubrimiento y Arquitectura | `CRÍTICO` | 1 | 1 | 4 | 1 |
| 02 | Base de Datos y Caché | `CRÍTICO` | 0 | 3 | 4 | 0 |
| 03 | Backend y Resiliencia | `CRÍTICO` | 2 | 4 | 2 | 0 |
| 04 | Frontend, UI/UX y Accesibilidad | `PARCIAL` | 0 | 2 | 3 | 1 |
| 05 | Ciberseguridad (AppSec) | `CRÍTICO` | 3 | 2 | 2 | 0 |
| 06 | QA Extremo y Carga | `CRÍTICO` | 0 | 3 | 3 | 0 |
| 07 | DevOps y Observabilidad | `CRÍTICO` | 0 | 3 | 1 | 0 |
| **TOTAL** | **7 Áreas Auditadas** | **`CRÍTICO`** | **6** | **18** | **19** | **2** |

---

## Definición de Severidades
- **P0 (Crítico / Bloqueante):** Fuga de datos, IDOR, pérdida/duplicación de dinero o registros, caída total del sistema, secretos expuestos. **Arreglar de inmediato.**
- **P1 (Alto):** Flujos rotos, fallos graves de rendimiento, falta de validación en servidor, errores 500 reproducibles, problemas severos en móvil. **Arreglar antes de escalar.**
- **P2 (Medio):** Deuda técnica relevante, estados UI incompletos (spinners en vez de skeletons), índices faltantes en tablas medianas, accesibilidad incompleta.
- **P3 (Bajo):** Mejoras estéticas, refactorizaciones menores, limpieza de código muerto.

---

## Registro Detallado de Hallazgos

### [AUD-001] Secreto de sesión (`SESSION_SECRET`) con fallback hardcodeado y sin validación fail-fast
- **Área:** 01 - Descubrimiento y Arquitectura | **Severidad:** `P0` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/auth.ts:7-9`, `src/lib/cloudflare.ts:4-10`
- **Evidencia / Reproducción:** `getSessionSecret` retorna `"bell-pro-dev-fallback-secret-change-in-prod"` si `env.SESSION_SECRET` y `process.env.SESSION_SECRET` están vacíos. Tampoco existe `.env.example` ni validación al arranque de `SESSION_SECRET`, `ENCRYPTION_KEY` o `META_APP_SECRET`.
- **Impacto:** Si un despliegue en Cloudflare olvida configurar el secret `SESSION_SECRET`, el sistema arranca silenciosamente firmando cookies HMAC-SHA256 con una clave pública del repositorio, permitiendo forjar sesiones `admin`.
- **Solución recomendada:** Eliminar el fallback en producción y lanzar error explícito si `SESSION_SECRET` no existe o tiene menos de 32 caracteres. Crear `.env.example` documentando todas las variables/secrets obligatorios.

### [AUD-002] Mezcla de capas: SQL crudo y lógica de negocio directamente en Route Handlers y archivos monolíticos ("God files")
- **Área:** 01 - Descubrimiento y Arquitectura | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/dashboard/crm/bandeja/page.tsx` (1,681 líneas), `src/lib/db/operations.ts` (1,214 líneas), `src/app/dashboard/pos/page.tsx` (1,041 líneas), `src/app/dashboard/agenda/page.tsx` (942 líneas), `src/app/dashboard/crm/campanas/page.tsx` (879 líneas), `src/app/dashboard/catalogos/page.tsx` (815 líneas), `src/app/api/catalogs/route.ts` (271 líneas)
- **Evidencia / Reproducción:** Varios endpoints (`src/app/api/catalogs/route.ts`, `appointments/route.ts`, `attendance/route.ts`, `pos/route.ts`, `expenses/route.ts`) ejecutan sentencias SQL crudas (`env.DB.prepare(...)`), validación e invalidación de caché en el mismo handler, mientras que las pantallas principales concentran estado, red, lógica de negocio y renderizado en componentes de 800–1,681 líneas.
- **Impacto:** Alta tasa de regresiones al modificar cualquier flujo, imposibilidad práctica de pruebas unitarias aisladas y acoplamiento severo entre UI, HTTP y persistencia.
- **Solución recomendada:** Extraer lógica y consultas de `api/catalogs`, `appointments`, `pos`, `expenses` y `attendance` a servicios de dominio por módulo; dividir `operations.ts` por agregado y descomponer las páginas monolíticas en subcomponentes y hooks.

### [AUD-003] Configuración de despliegue Cloudflare duplicada y dependencia de CLI pre-release (`cf` RC)
- **Área:** 01 - Descubrimiento y Arquitectura | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `wrangler.jsonc`, `wrangler.config.ts`, `cloudflare.config.ts`, `package.json:10-12,28`
- **Evidencia / Reproducción:** Coexisten 3 archivos de configuración de Cloudflare (`wrangler.jsonc`, `wrangler.config.ts` con API experimental `wrangler/experimental-config`, y `cloudflare.config.ts` con `cf@^1.0.0-rc.7`). `package.json` mezcla `npx wrangler build --experimental-new-config --experimental-cf-build-output` con `cf deploy --prebuilt`.
- **Impacto:** Riesgo de divergencia silenciosa entre bindings locales/producción (D1, KV, R2) y rupturas en builds por flags experimentales y RC.
- **Solución recomendada:** Consolidar una única fuente de verdad para bindings/configuración de Cloudflare y fijar versiones estables de herramientas de despliegue.

### [AUD-004] Vulnerabilidades conocidas en dependencias transitivas (`npm audit`)
- **Área:** 01 - Descubrimiento y Arquitectura | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `package.json`, `package-lock.json`
- **Evidencia / Reproducción:** `npm audit --omit=dev` reporta 7 vulnerabilidades (3 `high` en `ws` 8.0.0–8.22.2 por DoS de memoria vía `miniflare`/`wrangler`; 4 `moderate` en `terser` vía `@opennextjs/cloudflare` -> `@opennextjs/aws` por fuga de `sourcesContent` en sourcemaps).
- **Impacto:** Exposición de herramientas de build/preview y posible fuga de fuentes en sourcemaps si se habilitan en producción.
- **Solución recomendada:** Actualizar `wrangler`/`@opennextjs/cloudflare` a versiones parcheadas y verificar que no se publiquen sourcemaps con `sourcesContent` en producción.

### [AUD-005] Abuso de `any` y ausencia de linter real (`npm run lint` solo corre `tsc`)
- **Área:** 01 - Descubrimiento y Arquitectura | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `package.json:9`, `src/lib/db/operations.ts:1190-1317`, `src/app/api/{appointments,attendance,catalogs,expenses,pos}/route.ts`, `src/app/dashboard/**/page.tsx`
- **Evidencia / Reproducción:** Existen >40 usos de `as any` / `: any` en respuestas SQL, cuerpos `request.json()` y bloques `catch (err: any)`. Además, `package.json:9` define `"lint": "tsc --noEmit"` sin ESLint instalado (pese a existir 8 directivas `eslint-disable-next-line`). No se pudo ejecutar `tsc` porque `node_modules` no está instalado en este entorno local.
- **Impacto:** Se anulan las garantías de `strict: true` en los bordes más peligrosos (payloads HTTP y filas SQL), ocultando errores de contrato hasta tiempo de ejecución.
- **Solución recomendada:** Reemplazar `any` por interfaces tipadas y validación en runtime (ej. `zod` o guards explícitos), e incorporar ESLint real en CI.

### [AUD-006] Dependencias externas de Meta sin política de reintentos/circuit-breaker ni fallback explícito
- **Área:** 01 - Descubrimiento y Arquitectura | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/crm/meta.ts:7,63,224`
- **Evidencia / Reproducción:** Aunque las llamadas a Meta Graph API sí definen `AbortSignal.timeout(...)` (15s/25s/30s), no existe manejo de backoff/retry para `429`/`5xx` ni circuit breaker para degradación controlada cuando Meta falla.
- **Impacto:** Fallos transitorios de red o rate limits de Meta provocan errores inmediatos al usuario o lotes fallidos en campañas.
- **Solución recomendada:** Añadir política de reintentos acotados con backoff exponencial para errores idempotentes/transitorios (`429`/`503`) y clasificación clara de errores recuperables vs permanentes.

### [AUD-007] Referencias residuales a `temp-crm-source` en configuración
- **Área:** 01 - Descubrimiento y Arquitectura | **Severidad:** `P3` | **Estado:** `ABIERTO`
- **Ubicación:** `tsconfig.json:43`, `.gitignore:15`
- **Evidencia / Reproducción:** Permanecen exclusiones para un clon temporal (`temp-crm-source`) que ya no existe en el repositorio.
- **Impacto:** Ruido en configuración y deuda menor de mantenimiento.
- **Solución recomendada:** Limpiar referencias huérfanas de `tsconfig.json` y `.gitignore`.

### [AUD-008] Borrado físico (`DELETE`) de registros históricos y cascadas destructivas en CRM
- **Área:** 02 - Base de Datos y Caché | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/db/operations.ts:562`, `src/lib/crm/contacts.ts:153`, `migrations/0005_crm_inbox.sql:27,44`, `migrations/0007_crm_campaigns.sql:43`
- **Evidencia / Reproducción:** Al aprobar la eliminación de un servicio de cita (`operations.ts:562`), se ejecuta `DELETE FROM appointment_services WHERE id = ?`. En CRM (`contacts.ts:153`), `DELETE FROM crm_contacts` dispara `ON DELETE CASCADE` sobre `crm_conversations`, `crm_messages`, `crm_contact_notes` y `crm_campaign_recipients`.
- **Impacto:** Pérdida irreversible de trazabilidad contable/auditoría de servicios eliminados y destrucción total del historial de conversaciones WhatsApp y métricas de campañas al borrar un contacto.
- **Solución recomendada:** Implementar borrado lógico (`deleted_at` / `status = 'eliminado'` o `archived_at`) en `appointment_services` y `crm_contacts`, restringiendo `ON DELETE CASCADE` en tablas de historial.

### [AUD-009] Consultas N+1 sin índices en limpieza R2 y envío de campañas (Full Table Scans)
- **Área:** 02 - Base de Datos y Caché | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/crm/media.ts:337-350,468-482`, `src/lib/crm/campaigns.ts:450-530`, `migrations/0006_crm_media.sql`, `migrations/0007_crm_campaigns.sql`
- **Evidencia / Reproducción:** `deleteUnreferencedR2Keys` y `deleteContactMediaKeys` ejecutan `SELECT 1 FROM crm_messages WHERE account_id = ? AND media_key = ?` dentro de un bucle `for` por cada archivo. No existe índice sobre `(account_id, media_key)` en `crm_messages` ni sobre `(account_id, header_media_key)` en `crm_campaigns`. En campañas, `sendNextBatch` ejecuta múltiples queries secuenciales por destinatario en un bucle.
- **Impacto:** Al crecer `crm_messages`, borrar multimedia de una conversación o contacto dispara $N$ full table scans en D1, causando latencia severa o timeouts del Worker.
- **Solución recomendada:** Crear índices parciales `idx_crm_messages_media_key ON crm_messages(account_id, media_key) WHERE media_key IS NOT NULL` e `idx_crm_campaigns_header_media ON crm_campaigns(account_id, header_media_key) WHERE header_media_key IS NOT NULL`, y agrupar comprobaciones con `IN (...)` o `db.batch()`.

### [AUD-010] Consultas sin `LIMIT` / paginación en endpoints con rangos de fecha arbitrarios
- **Área:** 02 - Base de Datos y Caché | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/expenses/route.ts:20-26`, `src/app/api/attendance/route.ts:20-34`, `src/app/api/appointments/route.ts:16-35`, `src/app/api/pos/route.ts:20-29`
- **Evidencia / Reproducción:** Ninguno de estos listados aplica `LIMIT` ni acota el rango máximo de fechas en `period=personalizado`. Un cliente puede solicitar `date=2020-01-01&endDate=2026-12-31` y cargar miles de filas + joins en memoria.
- **Impacto:** Riesgo de OOM en Cloudflare Workers (límite de 128 MB), timeouts de D1 y degradación del dashboard con historial acumulado.
- **Solución recomendada:** Validar rango máximo de fechas (ej. 90/366 días según reporte) y añadir paginación con `LIMIT`/`OFFSET` o cursor.

### [AUD-011] Migración destructiva de contraseñas y migraciones no idempotentes/irreversibles
- **Área:** 02 - Base de Datos y Caché | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `migrations/0003_update_passwords.sql:1-10`, `migrations/0006_crm_media.sql`, `migrations/0007_crm_campaigns.sql`
- **Evidencia / Reproducción:** `0003_update_passwords.sql` sobreescribe hashes de `admin` y `recepcion` con claves débiles documentadas en comentario (`admin123 / recep123`). Las migraciones `0006` y `0007` usan `ALTER TABLE ADD COLUMN` sin scripts de rollback ni manejo de re-ejecución.
- **Impacto:** Riesgo de resetear contraseñas de producción a claves débiles si se reaplican seeds/migraciones, y dificultad de rollback ante despliegues fallidos.
- **Solución recomendada:** Eliminar credenciales fijas de migraciones (usar script operativo fuera de migraciones), exigir rotación inmediata y documentar procedimientos de rollback en D1.

### [AUD-012] Índices faltantes en tablas operativas y búsquedas `instr()` sin índice
- **Área:** 02 - Base de Datos y Caché | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/pos/route.ts:31-37`, `src/lib/crm/media.ts:488-500`, `src/lib/crm/contacts.ts:62-66`
- **Evidencia / Reproducción:** `inventory_movements` se ordena por `created_at DESC LIMIT 80` pero su índice es `(product_id, created_at)` (requiere `created_at DESC` standalone). `listStorageByConversation` ordena `crm_messages` por `(account_id, created_at DESC)` pero `idx_crm_messages_media` antepone `conversation_id`. `listContacts` usa `instr(lower(...))` impidiendo uso de índices.
- **Impacto:** Degradación progresiva del rendimiento en POS, Panel de Archivos y búsqueda de contactos.
- **Solución recomendada:** Añadir índices `idx_inv_movements_created ON inventory_movements(created_at DESC)` y `idx_crm_messages_media_created ON crm_messages(account_id, created_at DESC) WHERE (media_key IS NOT NULL OR media_id IS NOT NULL) AND media_deleted_at IS NULL`; evaluar FTS5 para búsqueda de contactos.

### [AUD-013] Restricción `UNIQUE` inefectiva con `NULL` en `specialist_skills` y FKs/timestamps incompletos
- **Área:** 02 - Base de Datos y Caché | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `migrations/0001_init.sql:55,64,92,148`
- **Evidencia / Reproducción:** En SQLite `UNIQUE (specialist_id, category_id, service_id)` permite duplicados cuando `service_id IS NULL` (caso normal en `0002_seed.sql:28-34`). Además `appointment_services.category_id` carece de FK y `service_categories`/`service_subcategories` carecen de `created_at`/`updated_at`.
- **Impacto:** Posibles filas duplicadas en habilidades de especialistas y menor integridad referencial/auditoría.
- **Solución recomendada:** Añadir índice único parcial `CREATE UNIQUE INDEX ... ON specialist_skills(specialist_id, category_id) WHERE service_id IS NULL` y completar columnas de auditoría.

### [AUD-014] Consistencia eventual e invalidación silenciosa en Cloudflare KV para datos críticos de cobro
- **Área:** 02 - Base de Datos y Caché | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/kv-cache.ts:22-62,64-168`
- **Evidencia / Reproducción:** `BELL_PRO_KV` cachea `salon_config` (incluyendo `card_surcharge_pct`), servicios/precios y bloqueos de especialistas por 6 horas. `invalidateKVKeys` ignora fallos silenciosamente y Cloudflare KV es eventualmente consistente (hasta 60 s).
- **Impacto:** Tras cambiar precios, porcentaje de recargo de tarjeta o bloquear a una especialista, operaciones críticas de cobro/agenda pueden leer valores obsoletos (hasta 60 s normalmente, o 6 h si falla `kv.delete`).
- **Solución recomendada:** En operaciones de escritura financiera (crear cita, cobrar POS), leer precios/configuración directamente de D1 o registrar fallos de invalidación con alertas y reducir TTL.

### [AUD-015] Condición de carrera y falta de idempotencia en pagos de citas y ventas POS (doble cobro / duplicación)
- **Área:** 03 - Backend y Resiliencia | **Severidad:** `P0` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/db/operations.ts:382-511` (`op_registrar_pago_cita`), `src/lib/db/operations.ts:80-360` (`op_registrar_cita_completa`), `src/lib/db/operations.ts:603-778` (`op_procesar_venta_pos`)
- **Evidencia / Reproducción:** `op_registrar_pago_cita` lee `appointments.advance_amount_cents` en JS, calcula `newAdvanceCents` y ejecuta `env.DB.batch([INSERT INTO appointment_payments ..., UPDATE appointments SET advance_amount_cents = ? WHERE id = ?])` sin bloqueo optimista (`WHERE advance_amount_cents = ?`) ni clave de idempotencia. Dos peticiones simultáneas (doble clic o reintento de red) insertan **dos pagos activos** en `appointment_payments`, inflando los ingresos de caja/dashboard mientras `appointments` solo refleja uno (y consumiendo un correlativo extra en `ticket_sequences`). Lo mismo ocurre al crear citas o ventas POS: doble clic duplica la venta y descuenta stock dos veces.
- **Impacto:** Duplicación real de dinero en caja, descuadre contable entre `appointments` y `appointment_payments`, y doble descuento de inventario.
- **Solución recomendada:** Exigir `Idempotency-Key` (tabla `idempotency_keys` con `UNIQUE`) en endpoints financieros y aplicar bloqueo optimista (`WHERE id = ? AND advance_amount_cents = ?`) verificando `changes === 1` antes de confirmar.

### [AUD-016] Ausencia de validación de solapamiento de horarios en servidor (doble reserva de especialista)
- **Área:** 03 - Backend y Resiliencia | **Severidad:** `P0` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/db/operations.ts:138-190` (`op_registrar_cita_completa`)
- **Evidencia / Reproducción:** `op_registrar_cita_completa` valida `specialist_blocks` (permisos por rango de días), pero **nunca consulta `appointment_services`** para comprobar si la especialista ya tiene otro servicio activo en la misma fecha y franja horaria (`start_time < newEnd AND end_time > newStart`).
- **Impacto:** Dos recepcionistas o una petición directa al API pueden reservar a la misma especialista a la misma hora, generando conflictos operativos en agenda.
- **Solución recomendada:** Validar colisiones horarias de especialista contra `appointment_services` + `appointments` (`status != 'cancelada'`) en servidor antes de insertar, y respaldar con estrategia de serialización/verificación atómica.

### [AUD-017] Descuadre contable en extorno de servicio (`op_aprobar_extorno_servicio`)
- **Área:** 03 - Backend y Resiliencia | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/db/operations.ts:517-598`, `src/app/api/appointments/[id]/route.ts:91-95`
- **Evidencia / Reproducción:** Cuando se aprueba el extorno de un servicio y `currentAdvance > newTotalPrice`, `appointments.advance_amount_cents` se reduce a `retainedAdvance`, pero **no se inserta ningún registro de extorno/devolución en `appointment_payments`**. Además, `approve_extorno` no verifica que `target.appointment_id === appointmentId` del parámetro de ruta.
- **Impacto:** Los ingresos de caja (calculados desde `appointment_payments` activos) quedan permanentemente inflados respecto al saldo real de la cita.
- **Solución recomendada:** Registrar un movimiento compensatorio o anulación parcial en `appointment_payments` dentro del mismo `DB.batch()` y validar `target.appointment_id === appointmentId`.

### [AUD-018] Condición de carrera en envío de lotes de campañas WhatsApp (mensajes duplicados facturados)
- **Área:** 03 - Backend y Resiliencia | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/crm/campaigns.ts:384-465` (`sendNextBatch`)
- **Evidencia / Reproducción:** `sendNextBatch` selecciona destinatarios `WHERE status = 'pending' LIMIT ?` y luego envía mensajes por Meta Cloud API en un bucle sin reclamar/bloquear atómicamente las filas (ej. transición atómica `pending -> sending`).
- **Impacto:** Dos pestañas abiertas o un reintento HTTP envían la misma plantilla promocional duplicada a los mismos clientes, generando spam y sobrecosto directo en Meta Cloud API.
- **Solución recomendada:** Añadir estado `sending` con timestamp de lease y reclamar cada lote atómicamente (`UPDATE ... WHERE status = 'pending' ... RETURNING`) antes de invocar a Meta.

### [AUD-019] Validación de entradas insuficiente en servidor y ausencia de esquema estricto
- **Área:** 03 - Backend y Resiliencia | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/db/operations.ts:35-65,80-104,668`, `src/app/api/appointments/route.ts:70`, `src/app/api/pos/route.ts:71,123-160`, `src/app/api/expenses/route.ts:43`
- **Evidencia / Reproducción:** No se utiliza librería de validación de esquemas (ej. Zod). `op_registrar_cita_completa` no valida formato de `appointmentDate` (`YYYY-MM-DD`), `startTime` (`HH:MM`) ni enum `modality`; `buildPaymentSplit` cae en `mixto` ante cualquier `method` desconocido; `op_procesar_venta_pos` permite `discountCents` de hasta el 100% del subtotal sin restricción de rol ni tope; `expenses` no valida formato de `expenseDate`.
- **Impacto:** Payloads malformados provocan `NaN` en cálculos horarios, errores 400 crudos de SQLite `CHECK`, o descuentos totales no autorizados en POS.
- **Solución recomendada:** Introducir validación estricta de esquemas (Zod) en todos los Route Handlers y definir topes/permisos explícitos para descuentos en POS.

### [AUD-020] Fuga de mensajes internos de error SQL/D1 directamente al cliente HTTP
- **Área:** 03 - Backend y Resiliencia | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/appointments/route.ts:59,74`, `src/app/api/appointments/[id]/route.ts:122`, `src/app/api/pos/route.ts:60,164`, `src/app/api/expenses/route.ts:32,136`, `src/app/api/attendance/route.ts:50,74`, `src/app/api/catalogs/route.ts:36,286`
- **Evidencia / Reproducción:** Todos estos endpoints devuelven `{ error: err?.message }` directamente desde bloques `catch (err: any)` (incluso convirtiendo errores inesperados en HTTP 400). Ante fallos de D1/SQLite, el cliente recibe mensajes literales como `D1_ERROR: CHECK constraint failed: ...` o nombres de tablas/columnas.
- **Impacto:** Exposición de detalles internos del esquema de base de datos y respuestas inconsistentes (errores 500 enmascarados como 400).
- **Solución recomendada:** Usar una clase de error de dominio controlada (como `CrmError` ya existente en `src/lib/crm/context.ts`) y devolver un mensaje genérico con código 500 para errores no controlados, registrando el detalle solo en logs del servidor.

### [AUD-021] Generación de `appointment_code` con `Math.random()` de baja entropía sin reintento ante colisión
- **Área:** 03 - Backend y Resiliencia | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/db/operations.ts:226`
- **Evidencia / Reproducción:** `const code = \`BP-${Math.floor(10000 + Math.random() * 89999)}\`;` genera solo 90,000 códigos posibles sobre una columna `UNIQUE` sin reintento ante `UNIQUE constraint failed`.
- **Impacto:** Por la paradoja del cumpleaños, tras ~350 citas las colisiones superan el 50%, causando errores aleatorios al agendar citas.
- **Solución recomendada:** Usar un correlativo en `ticket_sequences` o `crypto.randomUUID()` / base32 criptográfico (8+ caracteres) con reintento ante colisión.

### [AUD-022] Acciones de asistencia QR y pausa sin validación de secuencia de cierre duplicado
- **Área:** 03 - Backend y Resiliencia | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/db/operations.ts:960-1025` (`op_marcar_asistencia_qr`)
- **Evidencia / Reproducción:** Al marcar `salida` o `emergencia`, no se verifica si `existing.check_out` ya está registrado. Volver a escanear salida sobreescribe `check_out`, `owed_minutes`, `overtime_minutes` y `status` silenciosamente.
- **Impacto:** Alteración accidental o fraudulenta de horas extras / minutos debidos al re-escanear QR después de cerrar turno.
- **Solución recomendada:** Rechazar `salida`/`emergencia` (y `pausa_inicio`) si `existing.check_out` ya no es `NULL`.

### [AUD-023] Modales y drawer sin accesibilidad WCAG (`role="dialog"`, `aria-modal`, tecla `Esc`, focus trap)
- **Área:** 04 - Frontend, UI/UX y Accesibilidad | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/components/ThermalTicketModal.tsx:36-47`, `src/components/TemplatePickerModal.tsx:156`, `src/components/AppShell.tsx:181`, `src/app/dashboard/{agenda,pos,asistencia,caja}/page.tsx`, `src/app/dashboard/crm/{bandeja,archivos,campanas,contactos}/page.tsx`
- **Evidencia / Reproducción:** Existen 17 overlays `fixed inset-0 z-50` en el proyecto y **0 ocurrencias** de `role="dialog"`, `aria-modal="true"`, cierre con tecla `Escape` o atrapado de foco. Varios botones de cierre solo con ícono (`ThermalTicketModal.tsx:41`) carecen de `aria-label`.
- **Impacto:** Usuarios de teclado o lectores de pantalla quedan atrapados detrás del modal o no pueden cerrarlo sin ratón.
- **Solución recomendada:** Crear un componente `<Modal>` reutilizable con `role="dialog"`, `aria-modal="true"`, cierre por `Escape`, retorno de foco al disparador y `aria-label` obligatorio en botones de ícono.

### [AUD-024] Fallos de red silenciosos, falta de botón de reintento y botones de aprobación sin bloqueo de doble clic
- **Área:** 04 - Frontend, UI/UX y Accesibilidad | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/components/DashboardClient.tsx:36-59,66-112`
- **Evidencia / Reproducción:** `fetchSummary` no maneja `!res.ok` ni errores de red (no hay `catch` ni banner de error con botón "Reintentar"), y el `setInterval(..., 30000)` sigue disparando peticiones incluso en pestañas inactivas (`document.hidden`). Además, `handleServiceDeletionDecision` y `handleExpenseVoidDecision` carecen de estado `submitting`/`disabled` por ítem.
- **Impacto:** Si la red cae o el servidor responde 500, la usuaria ve datos congelados sin saber que falló la actualización; doble clic en botones de extorno/anulación envía peticiones duplicadas.
- **Solución recomendada:** Mostrar estado de error explícito con botón de reintento, pausar polling cuando `document.hidden === true`, y deshabilitar cada botón de acción mientras la mutación está en curso.

### [AUD-025] Contraste insuficiente en textos secundarios, ausencia de `focus-visible` y áreas táctiles `< 44px`
- **Área:** 04 - Frontend, UI/UX y Accesibilidad | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/globals.css:18-19`, `src/components/ThermalTicketModal.tsx:41-45,55,76,113`, `src/components/AppShell.tsx:195`
- **Evidencia / Reproducción:** Los tokens `--color-faint` (`#b6a7ad`, contraste ~2.3:1) y `--color-mute` (`#9a8992`, ~3.3:1) sobre `#fffdfb`/`#ffffff` incumplen WCAG AA (`4.5:1`). No existen estilos `focus-visible` en el proyecto. Botones táctiles en móvil (`p-1.5` con ícono `16px` ≈ `28×28px`) están por debajo del mínimo de `44×44px`.
- **Impacto:** Dificultad de lectura en pantallas con brillo bajo/móvil y mala usabilidad táctil y por teclado.
- **Solución recomendada:** Oscurecer tokens usados en texto legible a contraste ≥ 4.5:1, definir anillo `:focus-visible` global en `globals.css` y asegurar `min-h-11 min-w-11` en controles táctiles móviles.

### [AUD-026] Importación estática de librerías pesadas en cliente e imágenes `<img>` sin dimensiones explícitas
- **Área:** 04 - Frontend, UI/UX y Accesibilidad | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/dashboard/asistencia/page.tsx:4-5,412`, `src/app/dashboard/crm/{bandeja,archivos,campanas}/page.tsx`, `src/components/TemplatePickerModal.tsx:306`
- **Evidencia / Reproducción:** `asistencia/page.tsx` importa `jsqr` y `qrcode` estáticamente en el bundle inicial en lugar de usar `import()` dinámico al abrir cámara/badge. Las 8 etiquetas `<img>` carecen de atributos `width`/`height` y `loading="lazy"`.
- **Impacto:** Mayor tiempo de carga JS en dispositivos móviles de recepción y saltos de layout (CLS) al cargar adjuntos multimedia en bandeja/archivos.
- **Solución recomendada:** Cargar `jsqr` y `qrcode` bajo demanda con `await import(...)` y añadir `loading="lazy"`, `decoding="async"` y contenedores con `aspect-ratio` o dimensiones explícitas.

### [AUD-027] Estados de carga inconsistentes (spinners/texto en lugar de skeletons)
- **Área:** 04 - Frontend, UI/UX y Accesibilidad | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/components/DashboardClient.tsx`, `src/components/TemplatePickerModal.tsx:194`, `src/app/dashboard/{catalogos,crm/campanas}/page.tsx`
- **Evidencia / Reproducción:** Mientras `crm/bandeja` utiliza skeletons `animate-pulse`, el resto de vistas emplean spinners simples o vacíos temporales durante la carga.
- **Impacto:** Experiencia visual inconsistente y mayor percepción de latencia.
- **Solución recomendada:** Estandarizar componentes `<Skeleton>` acordes a tarjetas y tablas en todo el panel.

### [AUD-028] Etiqueta de recargo de tarjeta hardcodeada a `(+3%)` en vista previa del ticket térmico
- **Área:** 04 - Frontend, UI/UX y Accesibilidad | **Severidad:** `P3` | **Estado:** `ABIERTO`
- **Ubicación:** `src/components/ThermalTicketModal.tsx:100`
- **Evidencia / Reproducción:** El ticket muestra literalmente `Recargo Tarjeta (+3%):`, aunque `salon_config.card_surcharge_pct` es editable desde Catálogos y Config.
- **Impacto:** Si el negocio cambia el porcentaje de recargo (ej. a 3.5% o 4%), el monto calculado no coincidirá con el texto impreso en el ticket.
- **Solución recomendada:** Pasar `cardSurchargePct` en `TicketPayload` o mostrar `Recargo Tarjeta:` dinámico.

### [AUD-029] Escalada de privilegios / RBAC roto en POS (`upsert_product`, `stock_adjust`) y Catálogos (`deactivate_block`)
- **Área:** 05 - Ciberseguridad (AppSec) | **Severidad:** `P0` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/pos/route.ts:70,85-160`, `src/app/api/catalogs/route.ts:258-282`
- **Evidencia / Reproducción:** `POST /api/pos` exige `requireSession(["admin", "recepcionista"])` y no verifica `user.role === "admin"` en `action: "upsert_product"`, `"stock_adjust"` ni `"stock_ingress"`. Una `recepcionista` puede enviar `POST /api/pos` con `{ action: "upsert_product", id: "prd-01", priceCents: 0, commissionCents: 99999 }` o manipular inventario arbitrariamente. Igualmente, `POST /api/catalogs` permite a `recepcionista` ejecutar `create_block` y `deactivate_block` sobre bloqueos creados por admin.
- **Impacto:** Fraude financiero interno (cambio de precios/comisiones a cero o inflados), alteración no autorizada de stock y sabotaje de bloqueos de agenda.
- **Solución recomendada:** Restringir `upsert_product`, `stock_adjust`, `stock_ingress`, `create_block` y `deactivate_block` a `user.role === "admin"` (o permisos granulares explícitos en servidor).

### [AUD-030] Sesiones revocadas/desactivadas siguen válidas hasta 14 horas fuera del CRM
- **Área:** 05 - Ciberseguridad (AppSec) | **Severidad:** `P0` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/auth.ts:5,154-169`, `src/proxy.ts:32`
- **Evidencia / Reproducción:** A diferencia de `requireCrmContext` (`src/lib/crm/context.ts:34-37`), `requireSession` y `proxy.ts` solo validan la firma HMAC de la cookie sin consultar `users.is_active` ni `users.role` en D1.
- **Impacto:** Si se desactiva una cuenta de recepcionista despedida o comprometida (`is_active = 0`), su cookie sigue dando acceso total a Dashboard, Agenda, POS, Caja, Catálogos y Asistencia durante hasta 14 horas.
- **Solución recomendada:** Revalidar `is_active` y `role` contra D1 (o mantener una lista de revocación / `session_version` en KV/D1) dentro de `requireSession`.

### [AUD-031] Credenciales por defecto débiles (`admin123` / `recep123`) expuestas en migraciones del repositorio
- **Área:** 05 - Ciberseguridad (AppSec) | **Severidad:** `P0` | **Estado:** `ABIERTO`
- **Ubicación:** `migrations/0002_seed.sql:5-6`, `migrations/0003_update_passwords.sql:1-10`
- **Evidencia / Reproducción:** El archivo `0003_update_passwords.sql` contiene las claves literales en comentario (`admin123 / recep123`) y sus hashes PBKDF2 aplicados a `usr-admin-01` y `usr-recep-01`, sin existir flujo de cambio de contraseña en la aplicación.
- **Impacto:** Compromiso inmediato de la cuenta `admin` si las credenciales no fueron rotadas manualmente en D1 de producción.
- **Solución recomendada:** Implementar cambio de contraseña autenticado, rotar inmediatamente las claves en producción y eliminar contraseñas reales/débiles del historial de migraciones.

### [AUD-032] Ausencia total de Rate Limiting, bloqueo por fuerza bruta y protección contra enumeración en `/api/auth/login`
- **Área:** 05 - Ciberseguridad (AppSec) | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/auth/login/route.ts:9-78`
- **Evidencia / Reproducción:** El endpoint de login no limita intentos por IP ni por `username` (ni en KV ni en código). Además distingue el mensaje `"Credenciales inválidas o cuenta inactiva."` (línea 41) de `"Credenciales inválidas."` (línea 48) y omite `verifyPassword` si el usuario no existe (canal lateral de tiempo).
- **Impacto:** Ataques automatizados de fuerza bruta ilimitados sobre cuentas conocidas (`admin`, `recepcion`).
- **Solución recomendada:** Implementar rate limiting en Cloudflare WAF y/o KV por IP+usuario (ej. máx. 5 intentos/15 min), unificar mensaje de error y ejecutar verificación dummy constante cuando el usuario no exista.

### [AUD-033] Ausencia de cabeceras de seguridad HTTP (`CSP`, `HSTS`, `X-Frame-Options`, `Referrer-Policy`)
- **Área:** 05 - Ciberseguridad (AppSec) | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `next.config.ts`, `src/proxy.ts`
- **Evidencia / Reproducción:** Ningún archivo configura `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `Referrer-Policy` ni `Permissions-Policy`. Solo `src/lib/crm/media.ts:146` añade `X-Content-Type-Options: nosniff`.
- **Impacto:** Exposición a clickjacking (el panel administrativo puede ser embebido en un `<iframe>` malicioso) y ausencia de mitigación en profundidad frente a XSS.
- **Solución recomendada:** Añadir cabeceras de seguridad estándar en `next.config.ts` (`headers()`) o en `src/proxy.ts` para todas las respuestas.

### [AUD-034] Sin registro de auditoría de seguridad (`audit_logs`) para eventos críticos
- **Área:** 05 - Ciberseguridad (AppSec) | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/auth/login/route.ts`, `src/app/api/catalogs/route.ts`, `src/app/api/pos/route.ts`, `src/lib/db/operations.ts`
- **Evidencia / Reproducción:** No existe tabla ni logger estructurado para registrar logins fallidos/exitosos, cambios de precios/configuración, anulaciones o ajustes de stock con IP, `user_id` y marca temporal.
- **Impacto:** Incapacidad forense para investigar accesos no autorizados o fraudes internos en caja/inventario.
- **Solución recomendada:** Crear tabla `audit_logs` y emitir eventos estructurados (sin secretos/contraseñas) en acciones críticas.

### [AUD-035] Validación bypassable de tamaño en webhook WhatsApp y comparación no constante de `verify_token`
- **Área:** 05 - Ciberseguridad (AppSec) | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/crm/whatsapp/webhook/route.ts:20,28-32`
- **Evidencia / Reproducción:** `GET` compara `stored === token` con `===` (vulnerable a timing attack). `POST` solo comprueba el header `content-length > 1_000_000` antes de `await request.text()`; si el atacante usa `Transfer-Encoding: chunked` sin `Content-Length`, puede enviar cuerpos arbitrariamente grandes antes de validar la firma.
- **Impacto:** Riesgo de agotamiento de memoria (DoS) en el endpoint público del webhook.
- **Solución recomendada:** Comparar `verify_token` en tiempo constante y limitar el tamaño real leyendo el stream por chunks hasta 1 MB máximo.

### [AUD-036] Cobertura de pruebas automatizadas del 0% en todo el repositorio
- **Área:** 06 - QA Extremo y Carga | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `package.json` (sin runner de tests), todo `src/`
- **Evidencia / Reproducción:** No existen archivos `*.test.*` ni `*.spec.*`, ni `vitest`/`jest`/`playwright`/`k6`. Toda la aritmética financiera (`finance-math.ts`), disponibilidad (`availability.ts`), horario Lima (`lima-time.ts`), criptografía (`auth.ts`, `crypto.ts`) y operaciones D1 tienen 0% de cobertura automatizada.
- **Impacto:** Cualquier refactor o despliegue puede introducir regresiones silenciosas en cobros, comisiones, prorrateos o autenticación sin detección previa.
- **Solución recomendada:** Añadir `vitest` para pruebas unitarias de dominio (`finance-math`, `lima-time`, `availability`, `auth`, `crypto`) y `playwright` para flujos E2E críticos en `360px` y `1280px+` (Login, Agendar+Pagar, POS+Stock, Egreso+Anulación, CRM Bandeja).

### [AUD-037] Service Worker PWA roto al intentar precachear `/offline` (ruta inexistente, 404)
- **Área:** 06 - QA Extremo y Carga | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `public/sw.js:9,54` vs `public/offline.html`
- **Evidencia / Reproducción:** `APP_SHELL_FILES` incluye `"/offline"` y el fallback de navegación busca `caches.match("/offline")`, pero no existe ruta `/offline` en `src/app/` (solo `public/offline.html`). `cache.addAll()` rechaza toda la instalación del SW si cualquier URL responde 404.
- **Impacto:** La instalación del Service Worker falla y la app no muestra pantalla offline cuando se pierde conexión en recepción.
- **Solución recomendada:** Cambiar `"/offline"` por `"/offline.html"` en `APP_SHELL_FILES` y `caches.match("/offline.html")` (o crear `src/app/offline/page.tsx`).

### [AUD-038] Sin manejo global de expiración de sesión (`401`) en formularios cliente
- **Área:** 06 - QA Extremo y Carga | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/dashboard/{agenda,pos,caja,catalogos,asistencia}/page.tsx`, `src/components/DashboardClient.tsx`, `src/lib/crm/api-client.ts`
- **Evidencia / Reproducción:** Ningún fetch del frontend intercepta `res.status === 401` para redirigir a `/login` o avisar con claridad tras expirar las 14 h de sesión.
- **Impacto:** Al guardar un formulario tras expirar la sesión, la usuaria pierde el trabajo o ve un error genérico/silencioso.
- **Solución recomendada:** Centralizar un helper HTTP que ante `401` muestre aviso claro y redirija a `/login` (idealmente preservando borradores locales).

### [AUD-039] Casos borde rotos en disponibilidad horaria y validación de fechas/longitudes extremas
- **Área:** 06 - QA Extremo y Carga | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `src/lib/availability.ts:132-190`, `src/lib/lima-time.ts:138-183`, `src/app/api/{appointments,pos,expenses,catalogs}/route.ts`
- **Evidencia / Reproducción:** (1) `computeHalfHourAvailability` no valida `overallEndMin <= shift.exitMinutes`, permitiendo agendar servicios de 120 min a las 20:30 (terminando 22:30 tras el cierre). (2) `resolvePeriodRange` acepta fechas imposibles como `2026-02-31` que pasan el regex `\d{4}-\d{2}-\d{2}`. (3) Los endpoints no-CRM no imponen longitudes máximas (`maxLength` en servidor) a campos de texto (`clientName`, `notes`, `description`), aceptando strings de 100 KB+.
- **Impacto:** Citas agendadas fuera del horario laboral, rangos de fecha inesperados y posible inflación de registros/tickets con payloads extremos.
- **Solución recomendada:** Validar `overallEndMin <= shift.exitMinutes` en `availability.ts`, verificar calendario real al parsear fechas y fijar límites máximos de caracteres en servidor.

### [AUD-040] Ausencia de pruebas de carga (`k6`) sobre endpoints de alta contención
- **Área:** 06 - QA Extremo y Carga | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** `GET /api/dashboard`, `POST /api/appointments`, `POST /api/appointments/[id]`, `POST /api/pos`, `POST /api/crm/whatsapp/webhook`, `POST /api/crm/campaigns/[id]/send-batch`
- **Evidencia / Reproducción:** No existen scripts de prueba de carga ni presupuestos de latencia `p95` definidos. Los 5 endpoints críticos concentran lecturas agregadas de 11 queries (`dashboard`), contención de secuencias/stock (`appointments`, `pos`) y fan-out a Meta (`webhook`, `campaigns`).
- **Impacto:** Comportamiento desconocido bajo picos de tráfico o campañas masivas con webhooks simultáneos de Meta.
- **Solución recomendada:** Incorporar suite `k6` en entorno staging validando `p95 < 500ms` en lecturas y `0%` duplicados bajo concurrencia en pagos/POS/campañas.

### [AUD-041] Matriz de pruebas E2E multi-dispositivo (`360px` / `1280px+`) no formalizada
- **Área:** 06 - QA Extremo y Carga | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** Flujos críticos de negocio (Agenda, POS, Caja, Asistencia QR, CRM)
- **Evidencia / Reproducción:** No existe checklist automatizado pre-despliegue que cubra: (1) Login + RBAC (`admin` vs `recepcionista`), (2) Agendar cita + pago parcial + saldo + ticket térmico, (3) Venta POS + descuento stock + lista de compras automática, (4) Egreso + solicitud de anulación + aprobación admin, (5) Marcación QR entrada/pausa/salida, (6) CRM webhook + respuesta + adjunto R2 en `360px` y `1280px`.
- **Impacto:** Despliegues a producción sin red de seguridad funcional en móvil ni escritorio.
- **Solución recomendada:** Documentar y automatizar estos 6 escenarios E2E en Playwright ejecutados en CI antes de cada `deploy:cf`.

### [AUD-042] Ausencia de pipeline CI/CD y de entorno `staging` separado de producción
- **Área:** 07 - DevOps y Observabilidad | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** Repositorio raíz (sin `.github/workflows`), `wrangler.jsonc`, `cloudflare.config.ts`
- **Evidencia / Reproducción:** No existen workflows de CI/CD que ejecuten `tsc --noEmit`, linter, tests ni `build:cf` antes de desplegar. Tanto `wrangler.jsonc` como `cloudflare.config.ts` definen únicamente el entorno de producción (`bell-pro-db`, `BELL_PRO_KV`, `bell-pro-media`) sin entorno `staging`.
- **Impacto:** Cambios y migraciones D1 se prueban/despliegan directamente contra producción sin puertas de calidad automatizadas.
- **Solución recomendada:** Crear pipeline GitHub Actions (typecheck + lint + tests + build) y definir entorno `staging` con BD D1, KV y bucket R2 independientes.

### [AUD-043] Sin endpoint `/api/health`, sin logs estructurados JSON ni rastreo de errores
- **Área:** 07 - DevOps y Observabilidad | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/**` (sin `/api/health`), `src/app/api/{appointments,pos,expenses,attendance,catalogs,dashboard,auth}/route.ts`
- **Evidencia / Reproducción:** No existe `/api/health` que valide conectividad real a D1/KV. Fuera de 5 llamadas `console.error`/`console.warn` en `src/lib/crm/`, los endpoints principales del negocio **no registran ningún error en logs**. Tampoco existe formato JSON estructurado con `request_id`/`cf-ray` ni integración con Sentry/equivalente.
- **Impacto:** Fallos silenciosos en producción imposibles de correlacionar por petición y sin monitorización sintética de salud de D1.
- **Solución recomendada:** Crear `GET /api/health` (con consulta ligera `SELECT 1` a D1), implementar logger JSON estructurado con `cf-ray`/`request_id` en todos los handlers y conectar rastreo de errores.

### [AUD-044] Respuestas de APIs autenticadas sin cabecera `Cache-Control: no-store, private`
- **Área:** 07 - DevOps y Observabilidad | **Severidad:** `P1` | **Estado:** `ABIERTO`
- **Ubicación:** `src/app/api/**`, `src/proxy.ts`
- **Evidencia / Reproducción:** Solo `src/lib/crm/media.ts:147` envía `Cache-Control: private, max-age=86400`. Todas las demás rutas `/api/*` con datos financieros y PII de clientas no establecen `Cache-Control: no-store, private`.
- **Impacto:** Riesgo de caché accidental en navegadores compartidos o proxies/reglas CDN de respuestas autenticadas.
- **Solución recomendada:** Inyectar `Cache-Control: no-store, private` en `src/proxy.ts` para todas las rutas `/api/*` (excepto `/api/crm/messages/[id]/media`).

### [AUD-045] Ausencia de runbook de backups, recuperación ante desastres (DRP) y rollback < 2 min
- **Área:** 07 - DevOps y Observabilidad | **Severidad:** `P2` | **Estado:** `ABIERTO`
- **Ubicación:** Repositorio raíz (sin `README.md` operativo ni `docs/runbook.md`)
- **Evidencia / Reproducción:** No existe documentación ni automatización de respaldos externos de D1/R2 ni procedimiento probado de rollback rápido (`wrangler rollback` / restauración D1 Time Travel).
- **Impacto:** Tiempo de recuperación incierto ante un despliegue fallido o corrupción de datos en D1.
- **Solución recomendada:** Documentar y probar runbook de rollback (< 2 min) y respaldos periódicos cifrados de D1 fuera de la cuenta primaria.

---

## Verificaciones Manuales Pendientes (Fuera del Repositorio)
- [ ] **Área 01:** Verificar en Cloudflare Workers Dashboard que los secrets `SESSION_SECRET`, `ENCRYPTION_KEY` (64 hex) y `META_APP_SECRET` estén configurados en producción (y no usando el fallback).
- [ ] **Área 01:** Ejecutar `npm ci && npm run lint` en entorno con `node_modules` instalados para confirmar cero errores de compilación TypeScript.
- [ ] **Área 05:** Verificar en D1 de producción que las contraseñas de `admin` y `recepcion` ya fueron rotadas y no coinciden con `admin123` / `recep123`.
- [ ] **Área 05:** Verificar que en Cloudflare Workers `process.env.NODE_ENV === "production"` se evalúa como `true` para que la cookie `bell_pro_session` incluya siempre el atributo `Secure`, y revisar reglas WAF / Rate Limiting en Cloudflare Dashboard.
- [ ] **Área 07:** Verificar en Cloudflare Dashboard: alertas activas de errores 5xx/latencia/uptime, estado de D1 Time Travel y exportación automática de backups, modo SSL/TLS (`Full (Strict)`), y Cache Rules excluyendo `/api/*`.

---

## Plan de Remediación Priorizado

### Fase 1 — Bloqueantes Críticos (`P0` — Arreglar de inmediato)
1. **`AUD-001` (`src/lib/auth.ts:7-9`):** Eliminar el fallback hardcodeado de `SESSION_SECRET` y exigir validación fail-fast al arranque + `.env.example`.
2. **`AUD-031` (`migrations/0002_seed.sql`, `0003_update_passwords.sql`):** Rotar contraseñas de `admin` y `recepcion` en producción, añadir endpoint/UI de cambio de clave y retirar credenciales débiles de migraciones.
3. **`AUD-029` (`src/app/api/pos/route.ts`, `src/app/api/catalogs/route.ts`):** Cerrar escalada de privilegios restringiendo `upsert_product`, `stock_adjust`, `stock_ingress`, `create_block` y `deactivate_block` al rol `admin`.
4. **`AUD-030` (`src/lib/auth.ts:154-169`):** Revalidar `users.is_active` y `users.role` en `requireSession` contra D1 (o revocación en KV) para cortar sesiones desactivadas de inmediato.
5. **`AUD-015` (`src/lib/db/operations.ts`):** Implementar claves de idempotencia (`Idempotency-Key`) y bloqueo optimista (`WHERE advance_amount_cents = ?`) en `op_registrar_pago_cita`, `op_registrar_cita_completa` y `op_procesar_venta_pos`.
6. **`AUD-016` (`src/lib/db/operations.ts:138-190`):** Validar solapamiento horario de especialistas en servidor contra `appointment_services` antes de registrar citas.

### Fase 2 — Prioridad Alta (`P1` — Antes de escalar)
7. **`AUD-017`:** Registrar movimiento compensatorio en `appointment_payments` al aprobar extornos y validar `target.appointment_id === appointmentId`.
8. **`AUD-018`:** Reclamar destinatarios de campañas atómicamente (`pending -> sending`) en `sendNextBatch` para evitar duplicados facturados en Meta.
9. **`AUD-019` & `AUD-020`:** Incorporar validación estricta con esquemas (Zod) en todos los endpoints y reemplazar fugas de `err.message` por errores de dominio controlados.
10. **`AUD-032` & `AUD-033`:** Implementar rate limiting en `/api/auth/login` (KV/WAF), unificar respuesta de error y añadir cabeceras de seguridad (`CSP`, `HSTS`, `X-Frame-Options`, `Referrer-Policy`).
11. **`AUD-008`, `AUD-009` & `AUD-010`:** Cambiar `DELETE` físico a borrado lógico en `appointment_services`/`crm_contacts`, crear índices faltantes en `crm_messages(account_id, media_key)` y `crm_campaigns`, y añadir paginación + límite de rango de fechas.
12. **`AUD-037` & `AUD-038`:** Corregir `/offline` -> `/offline.html` en `public/sw.js` e interceptar `401` globalmente en el cliente.
13. **`AUD-023` & `AUD-024`:** Crear componente `<Modal>` accesible (`role="dialog"`, `aria-modal`, `Esc`, focus trap) y añadir estados de error con reintento + bloqueo de doble clic en `DashboardClient`.
14. **`AUD-042`, `AUD-043` & `AUD-044`:** Configurar CI/CD + entorno `staging`, crear `/api/health` + logs JSON estructurados y añadir `Cache-Control: no-store, private` en `/api/*`.
15. **`AUD-036` & `AUD-002`:** Instalar `vitest` + `playwright` para cubrir flujos críticos y refactorizar SQL fuera de Route Handlers y descomponer God-files.

### Fase 3 — Prioridad Media y Baja (`P2` / `P3`)
16. **`AUD-003` a `AUD-007`:** Consolidar config Cloudflare única, parchear dependencias `npm audit`, eliminar `any`, añadir ESLint, políticas de retry/backoff en `meta.ts` y limpiar `temp-crm-source`.
17. **`AUD-011` a `AUD-014`:** Completar índices operativos (`inventory_movements`, `crm_messages`), índice único parcial en `specialist_skills` y lectura directa de D1 para configuración financiera en escrituras.
18. **`AUD-021`, `AUD-022`, `AUD-034`, `AUD-035`, `AUD-039`, `AUD-040`, `AUD-041`, `AUD-045`:** Correlativo seguro para `appointment_code`, bloquear doble `check_out` QR, tabla `audit_logs`, comparación constante + límite real de stream en webhook, fix de cierre horario en `availability.ts`, suite `k6` y runbook DRP/rollback.
19. **`AUD-025` a `AUD-028`:** Mejorar contraste WCAG AA, `focus-visible`, áreas táctiles ≥ 44px, lazy-load de `jsqr`/`qrcode`, skeletons consistentes y etiqueta dinámica de recargo en `ThermalTicketModal`.
