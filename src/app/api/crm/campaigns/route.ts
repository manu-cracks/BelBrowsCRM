import { getAppEnv } from "@/lib/cloudflare";
import { createCampaign, listCampaigns, previewAudience } from "@/lib/crm/campaigns";
import { withCrm } from "@/lib/crm/context";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  if (q.get("preview") === "1") {
    return withCrm("owner", (ctx) =>
      previewAudience(ctx, {
        scope: q.get("scope") ?? "saved",
        tagId: q.get("tagId") ?? "",
      })
    );
  }
  return withCrm("owner", listCampaigns);
}

export async function POST(request: Request) {
  return withCrm("owner", async (ctx) =>
    createCampaign(ctx, await request.formData(), (await getAppEnv()).ENCRYPTION_KEY)
  );
}
