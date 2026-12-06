import { addNote, listNotes } from "@/lib/crm/contacts";
import { readBody, withCrm } from "@/lib/crm/context";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("agent", (ctx) => listNotes(ctx, id));
}

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("agent", async (ctx) => addNote(ctx, id, await readBody(request)));
}
