import { NextResponse } from "next/server";

export class AppError extends Error {
  constructor(
    message: string,
    readonly status: number = 400,
    readonly code?: string
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function getRequestId(request?: Request): string {
  return (
    request?.headers.get("cf-ray") ||
    request?.headers.get("x-request-id") ||
    crypto.randomUUID()
  );
}

export function logStructured(
  level: "info" | "warn" | "error",
  event: string,
  meta: Record<string, unknown> = {}
) {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...meta,
  });
  if (level === "error") console.error(payload);
  else if (level === "warn") console.warn(payload);
  else console.log(payload);
}

export function handleApiError(
  err: unknown,
  scope: string,
  request?: Request,
  fallbackMessage = "Ocurrió un error interno. Intenta nuevamente."
): NextResponse {
  const requestId = getRequestId(request);

  if (err instanceof AppError) {
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}), requestId },
      { status: err.status }
    );
  }

  const rawMessage = err instanceof Error ? err.message : String(err);

  if (rawMessage.startsWith("NO_AUTORIZADO")) {
    return NextResponse.json(
      { error: "No autenticado. Inicia sesión para continuar.", requestId },
      { status: 401 }
    );
  }
  if (rawMessage.startsWith("PROHIBIDO")) {
    return NextResponse.json(
      { error: "No tienes permisos para esta acción.", requestId },
      { status: 403 }
    );
  }

  // Never leak SQLite/D1/internal errors to the HTTP client.
  logStructured("error", `${scope}.unhandled_error`, {
    requestId,
    error: rawMessage,
  });

  return NextResponse.json({ error: fallbackMessage, requestId }, { status: 500 });
}
