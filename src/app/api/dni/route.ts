import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { lookupDniCascade } from "@/lib/dni-lookup";
import { handleApiError } from "@/lib/http-error";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    const url = new URL(request.url);
    const numero = String(url.searchParams.get("numero") || "");
    const result = await lookupDniCascade(env, numero);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err, "dni.lookup", request, "Error consultando DNI.");
  }
}
