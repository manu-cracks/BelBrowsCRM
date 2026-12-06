import { deleteContact, saveContact } from "@/lib/crm/contacts";
import { readBody, withCrm } from "@/lib/crm/context";

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("agent", async (ctx) => saveContact(ctx, await readBody(request), id));
}

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("owner", (ctx) => deleteContact(ctx, id));
}
