import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { AppError, handleApiError } from "@/lib/http-error";

interface DniLookupResult {
  dni: string;
  nombres: string;
  apellidos: string;
  nombreCompleto: string;
}

function toTitleCase(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function parseProviderPayload(dni: string, payload: Record<string, any>): DniLookupResult | null {
  // Soporta respuesta directa (apis.net.pe / decolecta) o anidada en `data` (apiperu.dev / factiliza)
  const src =
    payload && typeof payload.data === "object" && payload.data !== null ? payload.data : payload;

  const rawNombres = String(src?.nombres ?? src?.first_name ?? src?.nombre ?? "").trim();
  const rawPaterno = String(
    src?.apellidoPaterno ?? src?.apellido_paterno ?? src?.first_last_name ?? ""
  ).trim();
  const rawMaterno = String(
    src?.apellidoMaterno ?? src?.apellido_materno ?? src?.second_last_name ?? ""
  ).trim();
  const rawApellidos =
    [rawPaterno, rawMaterno].filter(Boolean).join(" ") ||
    String(src?.apellidos ?? "").trim();

  if (!rawNombres && !rawApellidos) {
    return null;
  }

  const nombres = toTitleCase(rawNombres);
  const apellidos = toTitleCase(rawApellidos);
  return {
    dni,
    nombres,
    apellidos,
    nombreCompleto: [nombres, apellidos].filter(Boolean).join(" "),
  };
}

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    const url = new URL(request.url);
    const numero = String(url.searchParams.get("numero") || "").replace(/\D/g, "");
    if (!/^\d{8}$/.test(numero)) {
      throw new AppError("Ingresa un DNI válido de 8 dígitos numéricos.", 400);
    }

    // 1. Revisar caché en Cloudflare KV (30 días) para ahorrar consultas y responder al instante
    const cacheKey = `dni:pe:${numero}`;
    if (env.BELL_PRO_KV) {
      try {
        const cached = await env.BELL_PRO_KV.get(cacheKey, "json");
        if (cached && typeof cached === "object" && "nombres" in cached) {
          return NextResponse.json({ ...(cached as DniLookupResult), cached: true });
        }
      } catch {
        // Ignorar fallo de lectura KV y continuar con API externa
      }
    }

    const token = (env.DNI_API_TOKEN || process.env.DNI_API_TOKEN || "").trim();
    if (!token) {
      throw new AppError(
        "Consulta DNI aún no configurada en el servidor (falta el secret DNI_API_TOKEN en Cloudflare). Puedes ingresar Nombres y Apellidos manualmente.",
        503
      );
    }

    const baseUrl = (
      env.DNI_API_URL ||
      process.env.DNI_API_URL ||
      "https://api.apis.net.pe/v2/reniec/dni"
    ).trim();

    const targetUrl = baseUrl.includes("{dni}")
      ? baseUrl.replace("{dni}", encodeURIComponent(numero))
      : `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}numero=${encodeURIComponent(numero)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let extRes: Response;
    try {
      extRes = await fetch(targetUrl, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });
    } catch {
      throw new AppError(
        "No se pudo conectar con el servicio de consulta DNI. Ingresa Nombres y Apellidos manualmente.",
        502
      );
    } finally {
      clearTimeout(timer);
    }

    if (extRes.status === 404 || extRes.status === 422) {
      throw new AppError("No se encontraron datos para ese número de DNI.", 404);
    }
    if (extRes.status === 401 || extRes.status === 403) {
      throw new AppError(
        "El token de consulta DNI (DNI_API_TOKEN) es inválido o expiró. Ingresa los datos manualmente.",
        502
      );
    }
    if (!extRes.ok) {
      throw new AppError(
        "El servicio de consulta DNI no respondió correctamente. Ingresa los datos manualmente.",
        502
      );
    }

    const payload = (await extRes.json().catch(() => null)) as Record<string, any> | null;
    const parsed = payload ? parseProviderPayload(numero, payload) : null;
    if (!parsed) {
      throw new AppError("No se encontraron nombres para ese DNI.", 404);
    }

    if (env.BELL_PRO_KV) {
      try {
        await env.BELL_PRO_KV.put(cacheKey, JSON.stringify(parsed), {
          expirationTtl: 60 * 60 * 24 * 30, // 30 días
        });
      } catch {
        // No bloquear si KV falla
      }
    }

    return NextResponse.json({ ...parsed, cached: false });
  } catch (err) {
    return handleApiError(err, "dni.lookup", request, "Error consultando DNI.");
  }
}
