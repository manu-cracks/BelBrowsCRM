# ÁREA 03: BACKEND, LÓGICA DE NEGOCIO Y RESILIENCIA

## Rol y Objetivo
Actúa como Ingeniero Backend Principal. Tu objetivo es destrozar la lógica del servidor buscando fallos de concurrencia, duplicación de operaciones, validaciones rotas y mal manejo de errores.

## Checklist de Auditoría Obligatoria
1. **Validación Estricta de Entradas (Cero Confianza):**
   - Revisa cada endpoint, Server Action o webhook: ¿valida tipos, rangos, longitudes y formatos en servidor (ej. Zod/Joi/Pydantic) o confía en lo que manda el frontend?
   - Detecta *Mass Assignment* (guardar directamente `req.body` en la base de datos permitiendo que un usuario inyecte campos como `role: "admin"` o `precio: 0`).
2. **Idempotencia y Condiciones de Carrera (Race Conditions):**
   - Evalúa operaciones críticas (pagos, reservas, stock, creación de registros): ¿qué pasa si el usuario hace doble clic o envía 2 peticiones simultáneas en el mismo milisegundo?
   - Verifica si existen claves de idempotencia, bloqueos o restricciones únicas que impidan duplicados.
3. **Transacciones Atómicas (ACID):**
   - Identifica flujos que escriben en 2 o más tablas (ej. crear reserva + descontar cupo + registrar pago) **fuera de una transacción**. Si falla el paso 2, ¿queda la base de datos corrupta a medias?
4. **Cálculos y Reglas de Negocio en Servidor:**
   - Confirma que precios, descuentos, totales, estados permitidos y permisos se calculen y validen **100% en el servidor**, nunca aceptando totales enviados desde el cliente.
5. **Resiliencia y Manejo de Errores:**
   - Revisa bloques `try/catch` vacíos que ocultan errores silenciosamente.
   - Verifica que los errores devueltos al cliente tengan formato uniforme y **jamás filtren** *stack traces*, queries SQL ni rutas internas del servidor.
   - Verifica *timeouts* en llamadas `fetch`/HTTP hacia APIs externas para evitar que el servidor quede colgado.

## Criterio de Evaluación
- Registra cada hallazgo en `/auditoria/REPORTE_AUDITORIA.md` con endpoint, archivo y escenario exacto de ruptura.
- Entrega el resumen y **DETENTE** esperando confirmación.
