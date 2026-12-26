"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { UserRole } from "@/lib/types";

const TABS: Array<{ href: string; label: string; superadminOnly?: boolean }> = [
  { href: "/dashboard/crm/bandeja", label: "Bandeja" },
  { href: "/dashboard/crm/contactos", label: "Contactos" },
  { href: "/dashboard/crm/campanas", label: "Campañas" },
  { href: "/dashboard/crm/archivos", label: "Archivos", superadminOnly: true },
  { href: "/dashboard/crm/configuracion", label: "Configuración", superadminOnly: true },
];

export default function CrmLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [role, setRole] = useState<UserRole | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: any) => {
        if (!active || !d?.user?.role) return;
        const r = d.user.role as UserRole;
        setRole(r);
        if (
          r !== "superadmin" &&
          (pathname.startsWith("/dashboard/crm/archivos") ||
            pathname.startsWith("/dashboard/crm/configuracion"))
        ) {
          router.replace("/dashboard/crm/bandeja");
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname, router]);

  const visibleTabs = TABS.filter((t) => !t.superadminOnly || role === "superadmin");
  const isBlockedRoute =
    role !== null &&
    role !== "superadmin" &&
    (pathname.startsWith("/dashboard/crm/archivos") ||
      pathname.startsWith("/dashboard/crm/configuracion"));

  return (
    <div className="space-y-5">
      <nav
        aria-label="Secciones del CRM"
        className="flex sm:inline-flex gap-1.5 p-1.5 rounded-2xl bg-card border border-line shadow-soft max-w-full overflow-x-auto snap-x snap-mandatory"
      >
        {visibleTabs.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            className={`snap-start min-h-10 inline-flex items-center px-4 py-2 rounded-xl text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
              pathname === href
                ? "bg-plum text-paper shadow-soft"
                : "text-body hover:bg-lilac hover:text-plum"
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {isBlockedRoute ? null : children}
    </div>
  );
}
