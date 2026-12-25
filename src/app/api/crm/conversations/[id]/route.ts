import { withCrm } from "@/lib/crm/context";
import { deleteConversation } from "@/lib/crm/inbox";

type Params = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("owner", (ctx) => deleteConversation(ctx, id, request));
}
