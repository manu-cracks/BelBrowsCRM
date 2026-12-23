import { getCampaignDetail } from "@/lib/crm/campaigns";
import { withCrm } from "@/lib/crm/context";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("owner", (ctx) => getCampaignDetail(ctx, id));
}
