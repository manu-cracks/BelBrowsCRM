import type { AppEnv } from "./cloudflare";
import { AppError } from "./http-error";

export interface DniRecord {
  dni: string;
  nombres: string;
  apellidos: string;
  nombreCompleto: string;
  phone?: string;
  source: "salon" | "apiperu" | "realtime_fallback";
  updatedAt?: string;
}

const KV_PREFIX = "dni:pe:";
const KV_TTL_SECONDS = 60 * 60 * 24 * 365; // 1 año renovable
const KV_MISS_PREFIX = "dni:miss:pe:";
const KV_MISS_TTL_SECONDS = 60 * 60 * 24; // 24 horas caché negativo

const KNOWN_FAKE_DNIS = new Set([
  "12345678",
  "87654321",
  "01234567",
  "76543210",
  "12341234",
  "11223344",
  "00000001",
  "00000012",
  "10000000",
  "98765432",
]);

export function isLikelyFakeDni(dni: string): boolean {
  if (/^(\d)\1{7}$/.test(dni)) return true; // 00000000 .. 99999999
  if (KNOWN_FAKE_DNIS.has(dni)) return true;
  if (/^(\d\d)\1{3}$/.test(dni)) return true; // 12121212, 01010101, etc.
  return false;
}

export function toTitleCaseName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function parseProviderPayload(
  dni: string,
  payload: Record<string, any>,
  source: "apiperu" | "realtime_fallback"
): DniRecord | null {
  if (!payload || typeof payload !== "object") return null;
  if (payload.success === false) return null;

  const src =
    payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
      ? payload.data
      : payload;

  const rawNombres = String(src?.nombres ?? src?.first_name ?? src?.nombre ?? "").trim();
  const rawPaterno = String(
    src?.apellido_paterno ?? src?.apellidoPaterno ?? src?.first_last_name ?? ""
  ).trim();
  const rawMaterno = String(
    src?.apellido_materno ?? src?.apellidoMaterno ?? src?.second_last_name ?? ""
  ).trim();
  const rawApellidos =
    [rawPaterno, rawMaterno].filter(Boolean).join(" ") ||
    String(src?.apellidos ?? "").trim();

  if (!rawNombres && !rawApellidos) return null;

  const nombres = toTitleCaseName(rawNombres);
  const apellidos = toTitleCaseName(rawApellidos);
  return {
    dni,
    nombres,
    apellidos,
    nombreCompleto: [nombres, apellidos].filter(Boolean).join(" "),
    source,
    updatedAt: new Date().toISOString(),
  };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function queryApiPeru(dni: string, token: string, customUrl?: string): Promise<DniRecord | null> {
  const isApisPeruJwt =
    (customUrl ? customUrl.includes("apisperu.com") : token.startsWith("eyJ") && token.split(".").length === 3);

  try {
    if (isApisPeruJwt) {
      const base = (customUrl || "https://dniruc.apisperu.com/api/v1/dni").replace(/\/+$/, "");
      const targetUrl = base.includes("{dni}")
        ? base.replace("{dni}", encodeURIComponent(dni))
        : `${base}/${encodeURIComponent(dni)}`;
      const sep = targetUrl.includes("?") ? "&" : "?";
      const res = await fetchWithTimeout(`${targetUrl}${sep}token=${encodeURIComponent(token)}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      });
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as Record<string, any> | null;
      return json ? parseProviderPayload(dni, json, "apiperu") : null;
    }

    const url = (customUrl || "https://apiperu.dev/api/dni").trim();
    const res = await fetchWithTimeout(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ dni }),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as Record<string, any> | null;
    return json ? parseProviderPayload(dni, json, "apiperu") : null;
  } catch {
    return null;
  }
}

async function queryRealtimeFallback(
  dni: string,
  token: string,
  customUrl?: string
): Promise<DniRecord | null> {
  // Por defecto usa Decolecta v1 (compatible tambien con apis.net.pe v2 / factiliza via DNI_FALLBACK_API_URL)
  const baseUrl = (customUrl || "https://api.decolecta.com/v1/reniec/dni").trim();
  const targetUrl = baseUrl.includes("{dni}")
    ? baseUrl.replace("{dni}", encodeURIComponent(dni))
    : `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}numero=${encodeURIComponent(dni)}`;

  try {
    const res = await fetchWithTimeout(targetUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as Record<string, any> | null;
    return json ? parseProviderPayload(dni, json, "realtime_fallback") : null;
  } catch {
    return null;
  }
}

export async function saveDniBackup(
  kv: KVNamespace | undefined,
  input: {
    dni: string;
    nombres: string;
    apellidos: string;
    phone?: string;
    source?: "salon" | "apiperu" | "realtime_fallback";
  }
): Promise<void> {
  if (!kv) return;
  const cleanDni = String(input.dni || "").replace(/\D/g, "");
  if (!/^\d{8}$/.test(cleanDni)) return;
  const nombres = toTitleCaseName(input.nombres || "");
  const apellidos = toTitleCaseName(input.apellidos || "");
  if (!nombres || !apellidos) return;

  const record: DniRecord = {
    dni: cleanDni,
    nombres,
    apellidos,
    nombreCompleto: `${nombres} ${apellidos}`.trim(),
    phone: input.phone ? String(input.phone).trim().slice(0, 30) : undefined,
    source: input.source || "salon",
    updatedAt: new Date().toISOString(),
  };

  try {
    await kv.put(`${KV_PREFIX}${cleanDni}`, JSON.stringify(record), {
      expirationTtl: KV_TTL_SECONDS,
    });
    // Si existía caché negativo de 24h para este DNI, se limpia de inmediato
    await kv.delete(`${KV_MISS_PREFIX}${cleanDni}`);
  } catch {
    // Nunca bloquear el registro de citas si KV falla
  }
}

export async function lookupDniCascade(env: AppEnv, rawDni: string): Promise<DniRecord & { cached: boolean }> {
  const numero = String(rawDni || "").replace(/\D/g, "");
  if (!/^\d{8}$/.test(numero)) {
    throw new AppError("Ingresa un DNI válido de 8 dígitos numéricos.", 400);
  }
  if (isLikelyFakeDni(numero)) {
    throw new AppError(
      "El DNI ingresado parece una secuencia de prueba inválida. Verifica los 8 dígitos reales.",
      400
    );
  }

  // CAPA 1: Respaldo propio del salón en Cloudflare KV (instantáneo, incluye registros manuales + celular)
  if (env.BELL_PRO_KV) {
    try {
      const cached = (await env.BELL_PRO_KV.get(`${KV_PREFIX}${numero}`, "json")) as DniRecord | null;
      if (cached && cached.nombres && cached.apellidos) {
        return { ...cached, cached: true };
      }
      // Caché negativo de 24h: evita gastar créditos de API Perú / Decolecta en DNIs inexistentes repetidos
      const negativeHit = await env.BELL_PRO_KV.get(`${KV_MISS_PREFIX}${numero}`);
      if (negativeHit) {
        throw new AppError(
          "DNI no encontrado en consultas recientes. Verifica los dígitos o ingresa Nombres y Apellidos manualmente; al guardar la cita quedará registrado para futuras visitas.",
          404
        );
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Continuar a proveedores externos si KV falla
    }
  }

  const apiPeruToken = (
    env.APIPERU_TOKEN ||
    process.env.APIPERU_TOKEN ||
    env.DNI_API_TOKEN ||
    process.env.DNI_API_TOKEN ||
    ""
  ).trim();
  const apiPeruUrl = (env.DNI_API_URL || process.env.DNI_API_URL || "").trim() || undefined;

  const fallbackToken = (
    env.DNI_FALLBACK_API_TOKEN ||
    process.env.DNI_FALLBACK_API_TOKEN ||
    ""
  ).trim();
  const fallbackUrl =
    (env.DNI_FALLBACK_API_URL || process.env.DNI_FALLBACK_API_URL || "").trim() || undefined;

  if (!apiPeruToken && !fallbackToken) {
    throw new AppError(
      "No encontrado en respaldo local y aún no hay token de API Perú configurado (APIPERU_TOKEN). Ingresa Nombres y Apellidos manualmente; al guardar la cita quedarán guardados para futuras consultas.",
      404
    );
  }

  // CAPA 2: Proveedor Primario — API Perú (apiperu.dev)
  if (apiPeruToken) {
    const primary = await queryApiPeru(numero, apiPeruToken, apiPeruUrl);
    if (primary) {
      await saveDniBackup(env.BELL_PRO_KV, { ...primary, source: "apiperu" });
      return { ...primary, cached: false };
    }
  }

  // CAPA 3: Proveedor Secundario en Tiempo Real (cubre 17-18 años / padrón recién actualizado)
  if (fallbackToken) {
    const secondary = await queryRealtimeFallback(numero, fallbackToken, fallbackUrl);
    if (secondary) {
      await saveDniBackup(env.BELL_PRO_KV, { ...secondary, source: "realtime_fallback" });
      return { ...secondary, cached: false };
    }
  }

  // Guardar caché negativo por 24h para proteger las cuotas (especialmente Decolecta 100/mes)
  if (env.BELL_PRO_KV) {
    try {
      await env.BELL_PRO_KV.put(`${KV_MISS_PREFIX}${numero}`, "1", {
        expirationTtl: KV_MISS_TTL_SECONDS,
      });
    } catch {
      // Ignorar fallo de escritura de caché negativo
    }
  }

  throw new AppError(
    "DNI no encontrado en API Perú ni en respaldo. Ingresa Nombres y Apellidos manualmente; al crear la cita se guardará en tu respaldo para futuras visitas.",
    404
  );
}
