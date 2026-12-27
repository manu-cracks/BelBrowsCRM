import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { lookupDniCascade } from "@/lib/dni-lookup";
import { handleApiError } from "@/lib/http-error";

const DNI_RL_WINDOW_SECONDS = 60;
const DNI_RL_MAX_PER_MIN = 15;

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    const session = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    // Rate-limit anti-spam suave (15 consultas/min por usuario) para cuidar las cuotas gratuitas
    if (env.BELL_PRO_KV) {
      try {
        const rlKey = `dni:rl:${session.id}`;
        const rawCount = await env.BELL_PRO_KV.get(rlKey);
        const count = rawCount ? Number(rawCount) || 0 : 0;
        if (count >= DNI_RL_MAX_PER_MIN) {
          return NextResponse.json(
            { error: "Demasiadas consultas de DNI en un minuto. Espera unos segundos e intenta nuevamente." },
            { status: 429, headers: { "Retry-After": String(DNI_RL_WINDOW_SECONDS) } }
          );
        }
        await env.BELL_PRO_KV.put(rlKey, String(count + 1), {
          expirationTtl: DNI_RL_WINDOW_SECONDS,
        });
      } catch {
        // Nunca bloquear la consulta si KV de rate-limit falla
      }
    }

    const url = new URL(request.url);
    const numero = String(url.searchParams.get("numero") || "");
    const result = await lookupDniCascade(env, numero);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err, "dni.lookup", request, "Error consultando DNI.");
  }
}
