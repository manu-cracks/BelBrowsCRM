import { CrmError, readBody, withCrm } from "@/lib/crm/context";
import { listConversations, openConversationForContact } from "@/lib/crm/inbox";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  return withCrm("agent", (ctx) =>
    listConversations(ctx, {
      search: q.get("search") ?? "",
      filter: q.get("filter") ?? "all",
      limit: Number(q.get("limit") ?? 40),
      offset: Number(q.get("offset") ?? 0),
    })
  );
}

export async function POST(request: Request) {
  return withCrm("agent", async (ctx) => {
    const body = await readBody(request);
    const contactId = typeof body.contactId === "string" ? body.contactId.trim() : "";
    if (!contactId) throw new CrmError("Falta el identificador del contacto.");
    return openConversationForContact(ctx, contactId);
  });
}
