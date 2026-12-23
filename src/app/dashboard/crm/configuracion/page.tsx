"use client";

import React, { useEffect, useState } from "react";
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

  return (
    <div className="space-y-4 max-w-xl">
      <h1 className="font-display text-3xl text-ink">Conexión de WhatsApp</h1>
      <div className="text-xs text-body">
        {config
          ? `Conectado: ${config.verified_name ?? ""} ${config.display_phone_number ?? ""}${
              config.registered_at ? "" : " (número sin registrar con PIN)"
            }`
          : "Sin configurar."}
      </div>
      <div className="text-xs text-sub">
        URL del webhook para Meta (suscribe el campo <b>messages</b>):
        <code className="block break-all text-ink">{webhookUrl}</code>
      </div>
      {message && <div className="text-xs text-plum">{message}</div>}
      <form onSubmit={save} className="bg-card border border-line rounded-2xl p-5 space-y-3">
        {FIELDS.map(([key, label, type]) => (
          <label key={key} className="block text-xs text-sub">
            {label}
            <input
              type={type}
              autoComplete="off"
              className="mt-1 w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              placeholder={
                config && (key === "access_token" || key === "verify_token")
                  ? "Guardado. Déjalo vacío para conservarlo"
                  : ""
              }
              value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </label>
        ))}
        <button
          disabled={busy}
          className="px-4 py-2 rounded-xl bg-plum text-paper text-xs cursor-pointer disabled:opacity-50"
        >
          Guardar y verificar
        </button>
      </form>
    </div>
  );
}
