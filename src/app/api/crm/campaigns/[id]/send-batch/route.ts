import { getAppEnv } from "@/lib/cloudflare";
import { sendCampaignBatch } from "@/lib/crm/campaigns";
import { withCrm } from "@/lib/crm/context";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("owner", async (ctx) =>
    sendCampaignBatch(ctx, id, (await getAppEnv()).ENCRYPTION_KEY)
  );
}
