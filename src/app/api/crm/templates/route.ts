import { getAppEnv } from "@/lib/cloudflare";
import { fetchTemplates } from "@/lib/crm/campaigns";
import { withCrm } from "@/lib/crm/context";

export async function GET() {
  return withCrm("agent", async (ctx) => fetchTemplates(ctx, (await getAppEnv()).ENCRYPTION_KEY));
}
