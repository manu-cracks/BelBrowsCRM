import { createTag, listTags } from "@/lib/crm/contacts";
import { readBody, withCrm } from "@/lib/crm/context";

export async function GET() {
  return withCrm("agent", listTags);
}

export async function POST(request: Request) {
  return withCrm("owner", async (ctx) => createTag(ctx, await readBody(request)));
}
