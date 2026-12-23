"use client";

import React, { useEffect, useState } from "react";
import { Check, CheckCircle2, Copy, Link2, ShieldAlert } from "lucide-react";
import { api } from "@/lib/crm/api-client";

interface Config {
  phone_number_id: string;
  waba_id: string;
  display_phone_number: string | null;
  verified_name: string | null;
  registered_at: string | null;
}

const FIELDS = [
  ["phone_number_id", "ID del número de teléfono", "text"],
  ["waba_id", "ID de la cuenta de WhatsApp Business (WABA)", "text"],
  ["access_token", "Token de acceso permanente", "password"],
  ["verify_token", "Token de verificación del webhook (lo inventas tú)", "password"],
  ["pin", "PIN de 6 dígitos (opcional, para registrar el número)", "password"],
] as const;

const EMPTY = { phone_number_id: "", waba_id: "", access_token: "", verify_token: "", pin: "" };

export default function ConfiguracionPage() {
  const [form, setForm] = useState(EMPTY);
  const [config, setConfig] = useState<Config | null>(null);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const apply = (c: Config | null) => {
    setConfig(c);
    setForm({ ...EMPTY, phone_number_id: c?.phone_number_id ?? "", waba_id: c?.waba_id ?? "" });
  };

  useEffect(() => {
    setWebhookUrl(`${window.location.origin}/api/crm/whatsapp/webhook`);
    api<{ config: Config | null }>("/api/crm/whatsapp/config")
      .then((d) => apply(d.config))
      .catch((e) => setMessage(e.message));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      apply((await api<{ config: Config }>("/api/crm/whatsapp/config", "PUT", form)).config);
      setMessage("Configuración guardada y verificada con Meta.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  };

  const copyWebhook = async () => {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback silencioso
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="eyebrow">CRM WhatsApp · Solo Admin</div>
        <h1 className="font-display text-3xl text-ink">Conexión de WhatsApp</h1>
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-lilac border border-plum/30 text-xs text-plum">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
        <form
          onSubmit={save}
          className="lg:col-span-3 bg-card border border-line rounded-2xl p-6 space-y-4 shadow-soft"
        >
          <div className="eyebrow">Credenciales Meta Cloud API</div>
          {FIELDS.map(([key, label, type]) => (
            <label key={key} className="block text-xs text-sub">
              {label}
              <input
                type={type}
                autoComplete="off"
                className="mt-1 w-full px-3.5 py-2.5 rounded-xl bg-paper border border-line text-xs text-ink"
                placeholder={
                  config && (key === "access_token" || key === "verify_token")
                    ? "Guardado y cifrado (AES-256-GCM). Déjalo vacío para conservarlo"
                    : ""
                }
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              />
            </label>
          ))}
          <button
            disabled={busy}
            className="px-5 py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer disabled:opacity-50"
          >
            {busy ? "Verificando..." : "Guardar y verificar"}
          </button>
        </form>

        <div className="lg:col-span-2 space-y-4">
          <div className="bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft">
            <div className="eyebrow">Estado de la línea</div>
            {config ? (
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 text-xs font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Conectado
                </div>
                <div className="text-sm font-medium text-ink">{config.verified_name || "Cuenta WhatsApp"}</div>
                <div className="text-xs text-sub tabular-nums">{config.display_phone_number || "Sin número visible"}</div>
                {!config.registered_at && (
                  <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    Número aún sin registrar con PIN de 6 dígitos.
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-sub">Aún no hay una línea de WhatsApp configurada.</div>
            )}
          </div>

          <div className="bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft">
            <div className="eyebrow flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-plum" />
              URL del Webhook para Meta
            </div>
            <p className="text-xs text-sub">
              Copia esta URL en Meta Developers y suscribe el campo <strong className="text-ink">messages</strong>.
            </p>
            <code className="block break-all text-[11px] font-mono bg-paper border border-line rounded-xl p-3 text-ink">
              {webhookUrl}
            </code>
            <button
              type="button"
              onClick={copyWebhook}
              className="w-full py-2 px-3.5 rounded-xl border border-line hover:bg-lilac hover:text-plum text-xs font-medium text-body flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">¡URL copiada!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar URL del webhook</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
