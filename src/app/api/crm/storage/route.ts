import { withCrm } from "@/lib/crm/context";
import { listStorageByConversation } from "@/lib/crm/media";

export async function GET() {
  return withCrm("superadmin", listStorageByConversation);
}
