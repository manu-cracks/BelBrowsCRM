"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["/dashboard/crm/bandeja", "Bandeja"],
  ["/dashboard/crm/contactos", "Contactos"],
  ["/dashboard/crm/campanas", "Campañas"],
  ["/dashboard/crm/archivos", "Archivos"],
  ["/dashboard/crm/configuracion", "Configuración"],
];

export default function CrmLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="space-y-5">
      <nav
        aria-label="Secciones del CRM"
        className="flex sm:inline-flex gap-1.5 p-1.5 rounded-2xl bg-card border border-line shadow-soft max-w-full overflow-x-auto snap-x snap-mandatory"
      >
        {TABS.map(([href, label]) => (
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
      {children}
    </div>
  );
}
