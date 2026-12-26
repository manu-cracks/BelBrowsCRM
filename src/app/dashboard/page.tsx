import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { op_dashboard_consolidado } from "@/lib/db/operations";
import { DashboardClient } from "@/components/DashboardClient";
import { isAdminRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const env = await getAppEnv();
  const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET);
  if (!isAdminRole(user.role)) {
    redirect("/dashboard/agenda");
  }
  const initialSummary = await op_dashboard_consolidado(env, { period: "diario" });

  return <DashboardClient initialSummary={initialSummary} userRole={user.role} />;
}
