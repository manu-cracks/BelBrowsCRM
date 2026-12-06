import { deleteTag } from "@/lib/crm/contacts";
import { withCrm } from "@/lib/crm/context";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withCrm("owner", (ctx) => deleteTag(ctx, id));
}
