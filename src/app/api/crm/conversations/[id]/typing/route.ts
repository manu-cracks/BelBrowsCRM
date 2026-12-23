import { getAppEnv } from "@/lib/cloudflare";
import { withCrm } from "@/lib/crm/context";
import { notifyTypingToCustomer } from "@/lib/crm/inbox";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("agent", async (ctx) =>
    notifyTypingToCustomer(ctx, id, (await getAppEnv()).ENCRYPTION_KEY)
  );
}
