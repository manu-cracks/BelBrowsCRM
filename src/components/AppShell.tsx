"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  CalendarClock,
  ShoppingBag,
  Wallet,
  FolderCog,
  QrCode,
  LogOut,
  Menu,
  X,
  Clock,
  ChevronRight,
  MessageCircle,
  KeyRound,
} from "lucide-react";
import type { SessionUser } from "@/lib/types";
import { PwaInstallButton, PwaNotificationToggle } from "@/components/PwaManager";
import { ChangePasswordModal } from "@/components/ChangePasswordModal";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/dashboard/agenda", label: "Agenda Citas", icon: CalendarClock },
  { href: "/dashboard/crm", label: "CRM WhatsApp", icon: MessageCircle },
  { href: "/dashboard/pos", label: "POS e Inventario", icon: ShoppingBag },
  { href: "/dashboard/caja", label: "Caja y Egresos", icon: Wallet },
  { href: "/dashboard/catalogos", label: "Catálogos y Config", icon: FolderCog },
  { href: "/dashboard/asistencia", label: "Asistencia QR", icon: QrCode },
];

function Wordmark({ size = "md", centered = false }: { size?: "sm" | "md"; centered?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className={`select-none focus-visible:outline-none ${
        centered ? "flex justify-center w-full" : "block"
      }`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/belbrows-logo-plum.png"
        alt="Bel Brows Centro Estética"
        width={227}
        height={149}
        className={`object-contain transition-opacity duration-200 hover:opacity-90 ${
          size === "sm" ? "h-10 w-auto" : "w-40 h-auto"
        }`}
      />
    </Link>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [limaClock, setLimaClock] = useState("");

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setLimaClock(
        now.toLocaleString("es-PE", {
          timeZone: "America/Lima",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
      );
    };
    updateClock();
    const t = setInterval(updateClock, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const roleBadge = user.role === "admin" ? "Dueña / Admin" : "Recepción";

  const renderNav = (onNavigate?: () => void) => (
    <nav className="space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={`group flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13px] transition-all duration-200 ease-out ${
              active
                ? "bg-plum text-paper shadow-soft"
                : "text-body hover:bg-lilac hover:text-plum hover:translate-x-1"
            }`}
          >
            <Icon
              strokeWidth={1.5}
              className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110 ${active ? "text-paper" : "text-sub group-hover:text-plum"}`}
            />
            <span className="flex-1 tracking-[0.02em]">{item.label}</span>
            {active && <ChevronRight strokeWidth={1.5} className="w-3.5 h-3.5 opacity-70" />}
          </Link>
        );
      })}
    </nav>
  );

  const renderFooter = () => (
    <div className="space-y-3">
      <PwaInstallButton compact />
      <PwaNotificationToggle />
      <div className="flex items-center gap-3 p-2.5 pr-3 rounded-2xl bg-paper border border-line">
        <div className="w-10 h-10 rounded-full bg-lilac border border-line-strong flex items-center justify-center font-display text-plum text-sm shrink-0">
          {initials(user.full_name)}
        </div>
        <div className="min-w-0">
          <div className="font-display text-[15px] text-ink truncate leading-tight">{user.full_name}</div>
          <div className="text-[9px] uppercase tracking-[0.22em] text-sub mt-1 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            {roleBadge}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            setDrawerOpen(false);
            setPasswordModalOpen(true);
          }}
          title="Cambiar contraseña"
          className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border border-line text-sub hover:text-plum hover:border-line-strong hover:bg-lilac/50 text-[10px] uppercase tracking-[0.14em] transition cursor-pointer"
        >
          <KeyRound strokeWidth={1.5} className="w-3.5 h-3.5 shrink-0" />
          <span>Clave</span>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          title="Cerrar sesión"
          className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border border-line text-sub hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 text-[10px] uppercase tracking-[0.14em] transition cursor-pointer"
        >
          <LogOut strokeWidth={1.5} className="w-3.5 h-3.5 shrink-0" />
          <span>Salir</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-paper text-ink">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 bg-card/95 backdrop-blur border-b border-line">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-11 min-w-11 flex items-center justify-center rounded-xl border border-line text-plum cursor-pointer"
            aria-label="Abrir menú"
          >
            <Menu strokeWidth={1.5} className="w-5 h-5" />
          </button>
          <Wordmark size="sm" />
        </div>
        <div className="text-[11px] tabular-nums text-plum bg-paper px-2.5 py-1 rounded-full border border-line">
          {limaClock}
        </div>
      </header>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <dialog
          open
          aria-modal="true"
          aria-label="Menú de navegación"
          className="lg:hidden fixed inset-0 z-50 m-0 h-full w-full max-h-none max-w-none bg-transparent flex p-0"
        >
          <button
            type="button"
            aria-label="Cerrar menú lateral"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-ink/40 backdrop-blur-sm cursor-default"
          />
          <aside className="relative z-10 w-72 bg-card border-r border-line h-full p-5 flex flex-col justify-between shadow-float overflow-y-auto animate-drawer-in">
            <div className="space-y-7">
              <div className="flex items-start justify-between">
                <Wordmark />
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="min-h-11 min-w-11 flex items-center justify-center rounded-full border border-line text-sub"
                  aria-label="Cerrar menú"
                >
                  <X strokeWidth={1.5} className="w-4 h-4" />
                </button>
              </div>
              <div className="eyebrow">Navegación</div>
              {renderNav(() => setDrawerOpen(false))}
            </div>
            <div className="pt-6">{renderFooter()}</div>
          </aside>
        </dialog>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-68 lg:flex-col lg:fixed lg:inset-y-0 bg-card border-r border-line px-5 py-7 justify-between overflow-y-auto">
        <div className="space-y-8">
          <div className="flex justify-center px-1">
            <Wordmark centered />
          </div>

          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-paper border border-line">
            <span className="flex items-center gap-2 text-[10px] uppercase tracking-[0.22em] text-sub">
              <Clock strokeWidth={1.5} className="w-3.5 h-3.5 text-plum" />
              Lima
            </span>
            <span className="text-xs tabular-nums text-plum">{limaClock}</span>
          </div>

          <div className="space-y-3">
            <div className="eyebrow px-1">Navegación</div>
            {renderNav()}
          </div>
        </div>

        <div className="pt-6 mt-6 border-t border-line">{renderFooter()}</div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 lg:pl-68 min-w-0">
        <div className="max-w-7xl mx-auto px-4 pt-5 pb-24 sm:px-6 lg:px-10 lg:py-10">{children}</div>
      </main>

      {/* Mobile Bottom Navigation Bar (App-like ergonomics) */}
      <nav
        aria-label="Accesos rápidos móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-md border-t border-line px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-float"
      >
        <div className="grid grid-cols-5 gap-1 max-w-md mx-auto">
          {(
            [
              { href: "/dashboard", label: "Inicio", icon: LayoutDashboard },
              { href: "/dashboard/agenda", label: "Agenda", icon: CalendarClock },
              { href: "/dashboard/crm", label: "CRM", icon: MessageCircle },
              { href: "/dashboard/pos", label: "POS", icon: ShoppingBag },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`min-h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-all duration-150 ${
                  active ? "text-plum bg-lilac scale-[1.03]" : "text-sub hover:text-plum"
                }`}
              >
                <Icon strokeWidth={active ? 2 : 1.5} className="w-[18px] h-[18px]" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-sub hover:text-plum cursor-pointer"
          >
            <Menu strokeWidth={1.5} className="w-[18px] h-[18px]" />
            <span>Más</span>
          </button>
        </div>
      </nav>

      <ChangePasswordModal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
      />
    </div>
  );
}
