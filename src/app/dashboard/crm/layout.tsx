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
      <nav className="flex gap-2 overflow-x-auto">
        {TABS.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className={`px-4 py-2 rounded-xl text-xs border ${
              pathname === href
                ? "bg-plum text-paper border-plum"
                : "border-line text-body hover:bg-lilac"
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
