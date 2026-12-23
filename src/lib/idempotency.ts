import { NextResponse } from "next/server";

/**
 * Ejecuta una operación de escritura con soporte opcional para cabecera `Idempotency-Key`.
 * Si la misma clave ya completó para `scope`, devuelve la respuesta guardada sin re-ejecutar.
 */
export async function withIdempotency(
  db: D1Database,
  scope: string,
  request: Request,
  execute: () => Promise<{ body: unknown; status?: number }>
): Promise<NextResponse> {
  const rawKey = request.headers.get("idempotency-key")?.trim();
  if (!rawKey) {
    const res = await execute();
    return NextResponse.json(res.body, { status: res.status ?? 200 });
  }

  const key = rawKey.slice(0, 128);
  const compositeKey = `${scope}:${key}`;

  try {
    const existing = await db
      .prepare("SELECT status_code, response_json FROM idempotency_keys WHERE key = ? LIMIT 1")
      .bind(compositeKey)
      .first<{ status_code: number; response_json: string | null }>();

    if (existing) {
      if (existing.response_json !== null) {
        return NextResponse.json(JSON.parse(existing.response_json), {
          status: existing.status_code,
          headers: { "X-Idempotent-Replayed": "true" },
        });
      }
      return NextResponse.json(
        { error: "Operación duplicada en progreso. Espera unos segundos." },
        { status: 409 }
      );
    }

    const claimed = await db
      .prepare(
        `INSERT OR IGNORE INTO idempotency_keys (key, scope, status_code, response_json, created_at)
         VALUES (?, ?, 0, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`
      )
      .bind(compositeKey, scope)
      .run();

    if ((claimed.meta?.changes ?? 0) === 0) {
      return NextResponse.json(
        { error: "Operación duplicada detectada." },
        { status: 409 }
      );
    }
  } catch {
    // Si la tabla idempotency_keys aún no fue migrada en un entorno legacy, continuar sin romper
    const res = await execute();
    return NextResponse.json(res.body, { status: res.status ?? 200 });
  }

  try {
    const res = await execute();
    const status = res.status ?? 200;
    await db
      .batch([
        db
          .prepare("UPDATE idempotency_keys SET status_code = ?, response_json = ? WHERE key = ?")
          .bind(status, JSON.stringify(res.body), compositeKey),
        // Auto-purga de claves antiguas (> 24 h) sin requerir cron externo
        db.prepare(
          "DELETE FROM idempotency_keys WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')"
        ),
      ])
      .catch(() => {});
    return NextResponse.json(res.body, { status });
  } catch (err) {
    // Liberar la clave en caso de error para permitir reintento legítimo
    await db
      .prepare("DELETE FROM idempotency_keys WHERE key = ? AND response_json IS NULL")
      .bind(compositeKey)
      .run()
      .catch(() => {});
    throw err;
  }
}
