import { withCrm } from "@/lib/crm/context";
import { deleteConversationMedia } from "@/lib/crm/media";

type Params = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  return withCrm("owner", (ctx) => deleteConversationMedia(ctx, id));
}
