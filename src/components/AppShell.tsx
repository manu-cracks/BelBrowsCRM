"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  CalendarClock,
  CalendarPlus,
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

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}> = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, adminOnly: true },
  { href: "/dashboard/agenda", label: "Agenda Citas", icon: CalendarClock },
  { href: "/dashboard/crm", label: "CRM WhatsApp", icon: MessageCircle },
  { href: "/dashboard/pos", label: "POS e Inventario", icon: ShoppingBag },
  { href: "/dashboard/caja", label: "Caja y Egresos", icon: Wallet },
  { href: "/dashboard/catalogos", label: "Catálogos y Config", icon: FolderCog, adminOnly: true },
  { href: "/dashboard/asistencia", label: "Asistencia QR", icon: QrCode },
];

function Wordmark({
  size = "md",
  centered = false,
  href = "/dashboard",
}: {
  size?: "sm" | "md";
  centered?: boolean;
  href?: string;
}) {
  return (
    <Link
      href={href}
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
          size === "sm" ? "h-10 w-auto" : "w-36 h-auto"
        }`}
      />
    </Link>
  );
}

function SidebarCornerBotanicals() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/sidebar-leaf-tl.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 w-24 h-auto opacity-85 animate-leaf-sway"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/sidebar-leaf-tr.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 w-20 h-auto opacity-85 animate-leaf-sway"
        style={{ animationDelay: "1.2s" }}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/sidebar-leaf-bl.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 w-20 h-auto opacity-80 animate-leaf-sway"
        style={{ animationDelay: "0.7s" }}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/sidebar-leaf-br.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 w-20 h-auto opacity-80 animate-leaf-sway"
        style={{ animationDelay: "1.8s" }}
      />
    </>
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

  const renderClockPill = () => (
    <div className="p-[3px] rounded-full bg-[#fffdfb]/90 border border-[#e3d7d3] shadow-soft">
      <div className="flex items-center justify-between px-3 py-1.5 rounded-full border border-[#ece2de] bg-[#fcf9f7]">
        <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] text-[#7b6873]">
          <Clock strokeWidth={1.5} className="w-3.5 h-3.5 text-plum/80" />
          Lima
        </span>
        <span className="text-[#c5b3b8] text-xs" aria-hidden="true">
          ·
        </span>
        <span className="text-[11px] font-medium tabular-nums text-ink">{limaClock}</span>
      </div>
    </div>
  );

  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || user.role === "admin");
  const homeHref = user.role === "admin" ? "/dashboard" : "/dashboard/agenda";

  const renderNav = (onNavigate?: () => void) => (
    <nav className="space-y-1">
      {visibleNavItems.map((item) => {
        const Icon = item.icon;
        const active =
          pathname === item.href ||
          (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={`group relative overflow-hidden flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-[13px] transition-all duration-200 ease-out ${
              active
                ? "bg-gradient-to-b from-[#55335d] to-[#3f2346] text-paper font-medium ring-1 ring-[#d8bacc]/75 shadow-[0_10px_22px_-10px_rgba(75,46,82,0.6)]"
                : "text-[#4b3546] hover:bg-[#efe6ef]/75 hover:text-plum hover:translate-x-1"
            }`}
          >
            <Icon
              strokeWidth={1.5}
              className={`w-[18px] h-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                active ? "text-paper" : "text-[#6c5567] group-hover:text-plum"
              }`}
            />
            <span className="flex-1 tracking-[0.02em] relative z-10">{item.label}</span>
            {active && (
              <>
                <ChevronRight
                  strokeWidth={1.6}
                  className="w-3.5 h-3.5 opacity-80 relative z-10"
                />
                {/* Delicado detalle botánico en la esquina inferior derecha de la píldora activa */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/sidebar-leaf-mini.png"
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-1 right-1 w-7 h-auto opacity-45 brightness-0 invert"
                />
              </>
            )}
          </Link>
        );
      })}
    </nav>
  );

  const renderFooter = () => (
    <div className="space-y-2.5">
      <PwaInstallButton compact />
      <PwaNotificationToggle />
      <div className="flex items-center gap-3 p-2.5 pr-3 rounded-2xl bg-[#fffdfb]/90 border border-[#e6dad6] shadow-soft">
        <div className="w-10 h-10 rounded-full bg-[#efe4e7] border border-[#d9c8cd] flex items-center justify-center font-display text-plum text-sm shrink-0">
          {initials(user.full_name)}
        </div>
        <div className="min-w-0">
          <div className="font-display font-medium text-[15px] text-ink truncate leading-tight">
            {user.full_name}
          </div>
          <div className="text-[9px] uppercase tracking-[0.2em] text-[#7b6873] mt-1 flex items-center gap-1.5">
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
          className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-[#fffdfb]/80 border border-[#e4d8d4] text-[#6d5966] hover:text-plum hover:border-[#cbb8be] hover:bg-[#f5ecf0] text-[10px] uppercase tracking-[0.14em] transition cursor-pointer"
        >
          <KeyRound strokeWidth={1.5} className="w-3.5 h-3.5 shrink-0" />
          <span>Clave</span>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          title="Cerrar sesión"
          className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-[#fffdfb]/80 border border-[#e4d8d4] text-[#6d5966] hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 text-[10px] uppercase tracking-[0.14em] transition cursor-pointer"
        >
          <LogOut strokeWidth={1.5} className="w-3.5 h-3.5 shrink-0" />
          <span>Salir</span>
        </button>
      </div>
    </div>
  );

  const renderSidebarCard = (onNavigate?: () => void, showClose?: boolean) => (
    <div className="h-full p-[5px] rounded-[24px] bg-[#fffdfb]/85 border border-[#e4d8d4] shadow-[0_14px_38px_-18px_rgba(75,46,82,0.22)]">
      <div className="relative h-full rounded-[19px] border border-[#dfd2ce] bg-gradient-to-b from-[#fffdfb] via-[#faf4f1] to-[#f4ebe7] px-4 py-5 flex flex-col justify-between overflow-y-auto overflow-x-hidden no-scrollbar">
        <SidebarCornerBotanicals />

        <div className="relative z-10 space-y-5">
          <div className="relative pt-1">
            <Wordmark centered href={homeHref} />
            {showClose && (
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="absolute -top-1 -right-1 min-h-9 min-w-9 flex items-center justify-center rounded-full bg-[#fffdfb]/90 border border-[#e2d6d2] text-sub hover:text-plum cursor-pointer"
                aria-label="Cerrar menú"
              >
                <X strokeWidth={1.5} className="w-4 h-4" />
              </button>
            )}
          </div>

          {renderClockPill()}

          <Link
            href="/dashboard/agenda?nueva=1"
            onClick={onNavigate}
            className="w-full py-2.5 px-3.5 rounded-2xl bg-gradient-to-b from-[#22a055] via-[#15803d] to-[#116530] hover:brightness-105 text-white text-xs font-semibold flex items-center justify-center gap-2 border border-emerald-300/70 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45),0_8px_18px_-8px_rgba(21,128,61,0.55)] transition-all"
          >
            <CalendarPlus strokeWidth={1.8} className="w-4 h-4 shrink-0" />
            <span>Nueva Cita</span>
          </Link>

          <div className="space-y-2.5 pt-1">
            <div className="flex items-center gap-2 px-1.5">
              <span className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#7b6873]">
                Navegación
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/sidebar-leaf-mini.png"
                alt=""
                aria-hidden="true"
                className="w-4 h-auto opacity-75"
              />
            </div>
            {renderNav(onNavigate)}
          </div>
        </div>

        <div className="relative z-10 pt-5 mt-5 border-t border-dashed border-[#daccc8]">
          {renderFooter()}
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen flex flex-col lg:flex-row bg-paper text-ink">
      {/* Fondo arquitectónico spa Bel Brows 100% estático en capa GPU fija (sin temblor ni re-encuadre) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 right-0 h-[100lvh] z-0 overflow-hidden transform-gpu will-change-transform"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/dashboard-spa-bg.jpg"
          alt=""
          className="h-full w-full object-cover object-center"
        />
        {/* Brillo sutil solo en la franja superior para nitidez del título sin opacar el fondo */}
        <div className="absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[#fffdfb]/35 via-[#fffdfb]/12 to-transparent" />
      </div>

      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 bg-card/90 backdrop-blur-md border-b border-line">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-11 min-w-11 flex items-center justify-center rounded-xl border border-line text-plum cursor-pointer"
            aria-label="Abrir menú"
          >
            <Menu strokeWidth={1.5} className="w-5 h-5" />
          </button>
          <Wordmark size="sm" href={homeHref} />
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
          className="lg:hidden fixed inset-0 z-50 m-0 h-full w-full max-h-none max-w-none bg-transparent flex p-2.5"
        >
          <button
            type="button"
            aria-label="Cerrar menú lateral"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-ink/40 backdrop-blur-sm cursor-default"
          />
          <aside className="relative z-10 w-[292px] h-full animate-drawer-in">
            {renderSidebarCard(() => setDrawerOpen(false), true)}
          </aside>
        </dialog>
      )}

      {/* Desktop Floating Framed Sidebar */}
      <aside className="hidden lg:block lg:w-[292px] lg:fixed lg:inset-y-0 z-20 p-3">
        {renderSidebarCard()}
      </aside>

      {/* Main Content (sin z-index fijo para no atrapar modales z-50 debajo del sidebar) */}
      <main className="relative flex-1 lg:pl-[292px] min-w-0">
        <div className="max-w-7xl mx-auto px-4 pt-5 pb-24 sm:px-6 lg:px-10 lg:py-10">{children}</div>
      </main>

      {/* Mobile Bottom Navigation Bar (App-like ergonomics) */}
      <nav
        aria-label="Accesos rápidos móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-md border-t border-line px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-float"
      >
        <div className="grid grid-cols-5 gap-1 max-w-md mx-auto">
          {(user.role === "admin"
            ? ([
                { href: "/dashboard", label: "Inicio", icon: LayoutDashboard },
                { href: "/dashboard/agenda", label: "Agenda", icon: CalendarClock },
                { href: "/dashboard/crm", label: "CRM", icon: MessageCircle },
                { href: "/dashboard/pos", label: "POS", icon: ShoppingBag },
              ] as const)
            : ([
                { href: "/dashboard/agenda", label: "Agenda", icon: CalendarClock },
                { href: "/dashboard/crm", label: "CRM", icon: MessageCircle },
                { href: "/dashboard/pos", label: "POS", icon: ShoppingBag },
                { href: "/dashboard/caja", label: "Caja", icon: Wallet },
              ] as const)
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
