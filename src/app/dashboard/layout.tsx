import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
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
    session = await getServerSession(env.SESSION_SECRET);
  } catch {
    session = await getServerSession();
  }

  if (!session) {
    redirect("/login");
  }

  return <AppShell user={session}>{children}</AppShell>;
}
