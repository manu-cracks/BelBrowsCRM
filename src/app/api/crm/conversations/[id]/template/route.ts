import { getAppEnv } from "@/lib/cloudflare";
import { sendConversationTemplate } from "@/lib/crm/campaigns";
import { withCrm } from "@/lib/crm/context";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("agent", async (ctx) =>
    sendConversationTemplate(ctx, id, await request.formData(), (await getAppEnv()).ENCRYPTION_KEY)
  );
}
