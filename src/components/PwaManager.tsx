"use client";

import React, { useEffect, useState } from "react";
import { Bell, BellOff, Download, Share } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let deferredPromptGlobal: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function PwaManager() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {});
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredPromptGlobal = e as BeforeInstallPromptEvent;
      notifyListeners();
    };

    const onAppInstalled = () => {
      deferredPromptGlobal = null;
      notifyListeners();
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  return null;
}

export function PwaInstallButton({ compact = false }: { compact?: boolean }) {
  const [canInstall, setCanInstall] = useState(false);
  const [isStandalone, setIsStandalone] = useState(true);
  const [isIos, setIsIos] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);

  useEffect(() => {
    const sync = () => setCanInstall(Boolean(deferredPromptGlobal));
    listeners.add(sync);
    sync();

    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);
    setIsStandalone(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIos(/iphone|ipad|ipod/.test(ua) && !/crios|fxios/.test(ua));

    return () => {
      listeners.delete(sync);
    };
  }, []);

  if (isStandalone) return null;

  const handleInstall = async () => {
    if (!deferredPromptGlobal) {
      if (isIos) setShowIosHint((prev) => !prev);
      return;
    }
    await deferredPromptGlobal.prompt();
    const choice = await deferredPromptGlobal.userChoice;
    if (choice.outcome === "accepted") {
      deferredPromptGlobal = null;
      notifyListeners();
    }
  };

  if (!canInstall && !isIos) return null;

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleInstall}
        className={
          compact
            ? "flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl bg-gradient-to-b from-[#efe3e6] to-[#e6d5da] hover:from-[#ead9de] hover:to-[#dfc9d0] border border-[#cfb9c0] shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] text-[#4b3546] text-xs font-medium transition cursor-pointer"
            : "flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-full bg-gradient-to-b from-[#f3e7ea] to-[#ebd9de] hover:from-[#eddce0] hover:to-[#e3cdd3] border border-[#d6c2c8] text-[#4b3546] text-xs font-medium transition cursor-pointer"
        }
      >
        {isIos && !canInstall ? <Share className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        <span>{isIos && !canInstall ? "Instalar en iPhone / iPad" : "Instalar App en Dispositivo"}</span>
      </button>

      {showIosHint && (
        <div className="p-2.5 rounded-xl bg-paper border border-line text-[11px] text-body leading-relaxed">
          En Safari toca el icono <strong>Compartir</strong> y selecciona{" "}
          <strong>&ldquo;Agregar a inicio&rdquo;</strong>.
        </div>
      )}
    </div>
  );
}

export function PwaNotificationToggle() {
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setSupported(true);
      setPermission(Notification.permission);
    }
  }, []);

  if (!supported) return null;

  const handleEnable = async () => {
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted" && "serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification("Bel Brows Pro", {
        body: "Notificaciones de alertas activadas en este dispositivo.",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url: "/dashboard" },
      });
    }
  };

  if (permission === "granted") {
    return (
      <div className="px-3 py-2 rounded-xl bg-emerald-50/90 border border-emerald-500/20 text-[11px] text-emerald-700 flex items-center justify-center gap-2">
        <Bell className="w-3.5 h-3.5 shrink-0" />
        <span>Alertas PWA activas</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleEnable}
      disabled={permission === "denied"}
      className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl bg-[#fffdfb]/90 hover:bg-[#f6efec] border border-[#e5dad6] shadow-soft text-[#4b3546] text-xs font-medium transition cursor-pointer disabled:opacity-50"
    >
      <BellOff className="w-3.5 h-3.5 text-plum" />
      <span>{permission === "denied" ? "Alertas bloqueadas" : "Activar Alertas PWA"}</span>
    </button>
  );
}
