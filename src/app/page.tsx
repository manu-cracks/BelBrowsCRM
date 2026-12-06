import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";

export const dynamic = "force-dynamic";

export default async function RootPage() {
  let session = null;
  try {
    const env = await getAppEnv();
    session = await getServerSession(env.SESSION_SECRET);
  } catch {
    session = await getServerSession();
  }
  redirect(session ? "/dashboard" : "/login");
}
