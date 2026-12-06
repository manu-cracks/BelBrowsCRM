import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { op_dashboard_consolidado } from "@/lib/db/operations";
import type { PeriodType } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);

    const url = new URL(request.url);
    const period = (url.searchParams.get("period") as PeriodType) || "diario";
    const refDate = url.searchParams.get("date") || undefined;
    const endDate = url.searchParams.get("endDate") || undefined;

    const summary = await op_dashboard_consolidado(env, { period, refDate, endDate });
    return NextResponse.json(summary);
  } catch (err: any) {
    const status = err?.message?.startsWith("NO_AUTORIZADO") ? 401 : 500;
    return NextResponse.json({ error: err?.message || "Error consultando dashboard" }, { status });
  }
}
