import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";

export async function GET() {
  const env = await getAppEnv();
  const session = await getServerSession(env.SESSION_SECRET);
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  return NextResponse.json({ user: session });
}
