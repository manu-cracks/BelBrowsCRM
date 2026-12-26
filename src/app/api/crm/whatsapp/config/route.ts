import { getAppEnv } from "@/lib/cloudflare";
import { readBody, withCrm } from "@/lib/crm/context";
import { getConfigSummary, saveConfig } from "@/lib/crm/whatsapp-config";

export async function GET() {
  return withCrm("superadmin", getConfigSummary);
}

export async function PUT(request: Request) {
  return withCrm("superadmin", async (ctx) =>
    saveConfig(ctx, await readBody(request), (await getAppEnv()).ENCRYPTION_KEY)
  );
}
