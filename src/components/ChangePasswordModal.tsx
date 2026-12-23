"use client";

import React, { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, X } from "lucide-react";

export function ChangePasswordModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (newPassword.length < 10) {
      setFeedback({ type: "err", text: "La nueva contraseña debe tener al menos 10 caracteres." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: "err", text: "La confirmación no coincide con la nueva contraseña." });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "No se pudo actualizar la contraseña." });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setFeedback({ type: "ok", text: "Contraseña actualizada correctamente." });
    } catch {
      setFeedback({ type: "err", text: "Error de conexión con el servidor." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="change-password-title"
      className="fixed inset-0 z-50 m-0 h-full w-full max-h-none max-w-none bg-transparent flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <button
        type="button"
        aria-label="Cerrar ventana de cambio de contraseña"
        onClick={onClose}
        className="fixed inset-0 bg-ink/40 backdrop-blur-sm cursor-default"
      />
      <div className="relative z-10 bg-card border border-line rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5 shadow-float animate-sheet-up sm:animate-modal-pop">
        <div className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto -mt-2 mb-1" />
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2.5">
            <KeyRound strokeWidth={1.5} className="w-5 h-5 text-plum" />
            <h3 id="change-password-title" className="font-display text-xl font-normal text-ink">
              Cambiar contraseña
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-full bg-paper border border-line text-sub hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="cp-current" className="block text-[11px] uppercase tracking-[0.18em] text-sub">
              Contraseña actual
            </label>
            <input
              id="cp-current"
              type={showPasswords ? "text" : "password"}
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-line bg-paper px-3.5 py-2.5 text-sm text-ink"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cp-new" className="block text-[11px] uppercase tracking-[0.18em] text-sub">
              Nueva contraseña (mín. 10 caracteres)
            </label>
            <input
              id="cp-new"
              type={showPasswords ? "text" : "password"}
              required
              minLength={10}
              maxLength={128}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-line bg-paper px-3.5 py-2.5 text-sm text-ink"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cp-confirm" className="block text-[11px] uppercase tracking-[0.18em] text-sub">
              Confirmar nueva contraseña
            </label>
            <input
              id="cp-confirm"
              type={showPasswords ? "text" : "password"}
              required
              minLength={10}
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border border-line bg-paper px-3.5 py-2.5 text-sm text-ink"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowPasswords((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs text-sub hover:text-plum cursor-pointer"
          >
            {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showPasswords ? "Ocultar contraseñas" : "Mostrar contraseñas"}</span>
          </button>

          {feedback && (
            <div
              role="alert"
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                feedback.type === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-line text-xs uppercase tracking-[0.16em] text-sub hover:text-ink cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-50 text-paper text-xs uppercase tracking-[0.16em] cursor-pointer"
            >
              {submitting ? "Guardando..." : "Guardar clave"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
