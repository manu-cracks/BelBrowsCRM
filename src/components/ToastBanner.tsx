"use client";

import React, { useEffect } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";

export function ToastBanner({
  type,
  text,
  onClose,
  autoCloseMs = 4200,
}: {
  type: "ok" | "err";
  text: string;
  onClose: () => void;
  autoCloseMs?: number;
}) {
  useEffect(() => {
    const id = setTimeout(onClose, autoCloseMs);
    return () => clearTimeout(id);
  }, [text, autoCloseMs, onClose]);

  const isOk = type === "ok";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-16 inset-x-4 sm:top-5 sm:inset-x-auto sm:right-5 z-50 sm:max-w-sm sm:w-full rounded-2xl border px-4 py-3 shadow-float backdrop-blur-md animate-fade-up flex items-start gap-3 text-xs ${
        isOk
          ? "bg-card/95 border-emerald-200 text-emerald-800"
          : "bg-card/95 border-rose-200 text-rose-800"
      }`}
    >
      {isOk ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
      ) : (
        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
      )}
      <span className="flex-1 leading-relaxed font-medium">{text}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar notificación"
        className="text-sub hover:text-ink cursor-pointer shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
