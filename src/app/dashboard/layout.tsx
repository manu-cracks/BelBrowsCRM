import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let session = null;
  try {
    const env = await getAppEnv();
    session = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
  } catch {
    session = null;
  }

  if (!session) {
    redirect("/login");
  }

  return <AppShell user={session}>{children}</AppShell>;
}
