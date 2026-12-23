import { NextResponse } from "next/server";
import { getAppEnv } from "@/lib/cloudflare";
import { CrmError, requireCrmContext, withCrm } from "@/lib/crm/context";
import { deleteMessageMedia, serveMessageMedia } from "@/lib/crm/media";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  try {
    const { id } = await params;
    const ctx = await requireCrmContext("agent");
    const env = await getAppEnv();
    return await serveMessageMedia(ctx, env, id, request);
  } catch (err) {
    if (err instanceof CrmError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[crm media GET]", err);
    return NextResponse.json({ error: "No se pudo cargar el archivo." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("owner", (ctx) => deleteMessageMedia(ctx, id));
}
