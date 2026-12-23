import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { handleApiError } from "@/lib/http-error";
import { op_dashboard_consolidado } from "@/lib/db/operations";
import type { PeriodType } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    const url = new URL(request.url);
    const period = (url.searchParams.get("period") as PeriodType) || "diario";
    const refDate = url.searchParams.get("date") || undefined;
    const endDate = url.searchParams.get("endDate") || undefined;

    const summary = await op_dashboard_consolidado(env, { period, refDate, endDate });
    return NextResponse.json(summary);
  } catch (err) {
    return handleApiError(err, "dashboard.get", request, "Error consultando dashboard.");
  }
}
