import { listContacts, saveContact } from "@/lib/crm/contacts";
import { readBody, withCrm } from "@/lib/crm/context";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  return withCrm("agent", (ctx) =>
    listContacts(ctx, {
      search: q.get("search") ?? "",
      tagId: q.get("tag") ?? "",
      page: Number(q.get("page") ?? 1),
    })
  );
}

export async function POST(request: Request) {
  return withCrm("agent", async (ctx) => saveContact(ctx, await readBody(request)));
}
