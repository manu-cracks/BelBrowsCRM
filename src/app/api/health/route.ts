import { NextResponse } from "next/server";
import { getAppEnv } from "@/lib/cloudflare";

export async function GET() {
  const startedAt = Date.now();
  try {
    const env = await getAppEnv();
    await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    return NextResponse.json(
      {
        status: "ok",
        db: "up",
        kv: env.BELL_PRO_KV ? "bound" : "unbound",
        r2: env.MEDIA ? "bound" : "unbound",
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      {
        status: "degraded",
        db: "down",
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
