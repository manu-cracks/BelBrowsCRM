import { getAppEnv } from "@/lib/cloudflare";
import { readBody, withCrm } from "@/lib/crm/context";
import { listMessages, sendMedia, sendMessage } from "@/lib/crm/inbox";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  const q = new URL(request.url).searchParams;
  return withCrm("agent", (ctx) =>
    listMessages(ctx, id, {
      before: q.get("before") ?? "",
      beforeId: q.get("beforeId") ?? "",
      limit: Number(q.get("limit") ?? 40),
    })
  );
}

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    return withCrm("agent", async (ctx) =>
      sendMedia(ctx, id, await request.formData(), (await getAppEnv()).ENCRYPTION_KEY)
    );
  }
  return withCrm("agent", async (ctx) =>
    sendMessage(ctx, id, await readBody(request), (await getAppEnv()).ENCRYPTION_KEY)
  );
}
