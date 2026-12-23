"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, User, Loader2, ArrowRight, Leaf, CalendarHeart, Gem } from "lucide-react";
import { PwaInstallButton } from "@/components/PwaManager";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "No se pudo iniciar sesión.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Error de conexión con el servidor.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.15fr_1fr] bg-paper">
      {/* Panel editorial con fondo seda/botánica + #47 Ambient Aurora */}
      <section className="relative hidden lg:flex flex-col justify-between overflow-hidden px-14 py-12 bg-[linear-gradient(135deg,#f3ebe8_0%,#efe6ef_55%,#fbe6da_100%)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-editorial-bg.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 mix-blend-multiply"
        />
        <div className="pointer-events-none absolute -right-24 top-24 w-[460px] h-[460px] rounded-full bg-card/60 blur-2xl animate-aurora-slow" />
        <div className="pointer-events-none absolute right-24 bottom-28 w-64 h-64 rounded-full border border-plum/10 animate-aurora-slow" style={{ animationDelay: "-6s" }} />
        <div className="pointer-events-none absolute right-10 bottom-14 w-96 h-96 rounded-full border border-plum/10" />

        <div className="relative flex items-center justify-between text-[10px] uppercase tracking-[0.3em] text-sub">
          <span>Panel interno</span>
          <span>America/Lima · UTC−5</span>
        </div>

        <div className="relative max-w-xl space-y-7">
          <div className="eyebrow">Bienvenida</div>
          <h2 className="font-display text-6xl leading-[1.05] text-ink">
            Belleza con intención.
            <br />
            <span className="italic text-plum">Gestión con calma.</span>
          </h2>
          <p className="text-[15px] leading-relaxed text-body max-w-sm font-light">
            Agenda, caja, inventario y equipo en un solo lugar, pensado para el ritmo de tu salón.
          </p>
          <div className="flex flex-wrap gap-6 pt-2 text-[10px] uppercase tracking-[0.2em] text-body">
            <span className="flex items-center gap-2">
              <Leaf strokeWidth={1.25} className="w-5 h-5 text-plum" /> Salón &amp; Spa
            </span>
            <span className="flex items-center gap-2">
              <Gem strokeWidth={1.25} className="w-5 h-5 text-plum" /> Micropigmentación
            </span>
            <span className="flex items-center gap-2">
              <CalendarHeart strokeWidth={1.25} className="w-5 h-5 text-plum" /> Citas al día
            </span>
          </div>
        </div>

        <div className="relative flex items-center gap-4 text-[10px] uppercase tracking-[0.3em] text-sub">
          <span className="font-display normal-case tracking-[0.2em] text-ink text-sm">BELBROWS PRO</span>
          <span className="h-px flex-1 bg-plum/15" />
          <span>Experiencias más serenas</span>
        </div>
      </section>

      {/* Formulario */}
      <section className="relative flex items-center justify-center p-5 sm:p-10 overflow-hidden">
        {/* Fondo editorial + Aurora también en móvil (< lg) */}
        <div className="lg:hidden pointer-events-none absolute inset-0 bg-[linear-gradient(155deg,#f3ebe8_0%,#efe6ef_52%,#fbe6da_100%)]" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-editorial-bg.jpg"
          alt=""
          aria-hidden="true"
          className="lg:hidden pointer-events-none absolute inset-0 h-full w-full object-cover opacity-40 mix-blend-multiply"
        />
        <div className="lg:hidden pointer-events-none absolute -top-16 -right-16 w-64 h-64 rounded-full bg-card/70 blur-2xl animate-aurora-slow" />
        <div className="relative z-10 w-full max-w-md space-y-8">
          <div className="text-center space-y-3">
            <div className="font-display text-3xl sm:text-4xl tracking-[0.2em] text-ink pl-[0.2em]">BELBROWS PRO</div>
            <div className="text-[10px] uppercase tracking-[0.42em] text-sub">Salón · Spa · Micropigmentación</div>
          </div>

          <div
            className={`bg-card border border-line rounded-3xl p-6 sm:p-8 shadow-soft space-y-6 animate-fade-up ${
              error ? "animate-error-shake" : ""
            }`}
          >
            <div className="space-y-1.5">
              <div className="eyebrow">Acceso</div>
              <h1 className="font-display text-3xl font-normal tracking-tight text-ink">Inicia sesión</h1>
              <p className="text-xs text-sub">Panel administrativo · Dueña y Recepción</p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[10px] uppercase tracking-[0.2em] text-sub block">Usuario</label>
                <div className="relative">
                  <User strokeWidth={1.5} className="w-4 h-4 text-mute absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Ingresa tu usuario"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-paper border border-line focus:border-plum focus:bg-card focus:ring-4 focus:ring-plum/10 text-sm text-ink outline-none transition"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] uppercase tracking-[0.2em] text-sub block">Contraseña</label>
                <div className="relative">
                  <Lock strokeWidth={1.5} className="w-4 h-4 text-mute absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-11 py-3 rounded-xl bg-paper border border-line focus:border-plum focus:bg-card focus:ring-4 focus:ring-plum/10 text-sm text-ink outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Ocultar contraseña" : "Ver contraseña"}
                    title={showPassword ? "Ocultar contraseña" : "Ver contraseña"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-mute hover:text-plum transition cursor-pointer"
                  >
                    {showPassword ? <EyeOff strokeWidth={1.5} className="w-4 h-4" /> : <Eye strokeWidth={1.5} className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="group w-full py-3.5 px-5 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-60 text-paper text-sm tracking-[0.04em] transition flex items-center justify-between gap-2 cursor-pointer shadow-soft"
              >
                {loading ? (
                  <>
                    <span>Verificando acceso…</span>
                    <Loader2 className="w-4 h-4 animate-spin" />
                  </>
                ) : (
                  <>
                    <span>Ingresar al panel</span>
                    <ArrowRight strokeWidth={1.5} className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
                  </>
                )}
              </button>
            </form>

            <PwaInstallButton />
          </div>

          <div className="flex items-center gap-4 text-[9px] uppercase tracking-[0.28em] text-mute">
            <span className="h-px flex-1 bg-line-strong" />
            <span>Acceso exclusivo · America/Lima</span>
            <span className="h-px flex-1 bg-line-strong" />
          </div>
        </div>
      </section>
    </div>
  );
}
