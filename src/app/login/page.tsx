"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Eye,
  EyeOff,
  Lock,
  User,
  Loader2,
  ArrowRight,
  Leaf,
  CalendarHeart,
  Gem,
} from "lucide-react";
import { PwaInstallButton } from "@/components/PwaManager";

function BotanicalSprig({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 140"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M14 132 C28 96, 52 64, 96 14"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M36 96 C22 86, 18 70, 26 58 C36 68, 42 82, 36 96 Z"
        stroke="currentColor"
        strokeWidth="1.1"
      />
      <path
        d="M54 72 C68 68, 84 74, 90 86 C76 88, 62 82, 54 72 Z"
        stroke="currentColor"
        strokeWidth="1.1"
      />
      <path
        d="M68 52 C56 42, 54 28, 62 18 C72 26, 74 40, 68 52 Z"
        stroke="currentColor"
        strokeWidth="1.1"
      />
      <path
        d="M82 34 C94 32, 106 38, 112 48 C100 50, 88 44, 82 34 Z"
        stroke="currentColor"
        strokeWidth="1.1"
      />
    </svg>
  );
}

function BelBrowsMonogram() {
  return (
    <div className="flex flex-col items-center text-center select-none animate-fade-up">
      <div className="relative w-16 h-16 flex items-center justify-center mb-2">
        <svg viewBox="0 0 80 80" fill="none" aria-hidden="true" className="absolute inset-0 w-full h-full text-plum/45">
          <circle cx="40" cy="40" r="32" stroke="currentColor" strokeWidth="1" />
          <circle cx="42" cy="39" r="29" stroke="currentColor" strokeWidth="0.7" opacity="0.6" />
          <path d="M10 46 C26 36, 56 34, 72 42" stroke="currentColor" strokeWidth="0.9" strokeLinecap="round" />
        </svg>
        <span className="font-display italic text-[28px] leading-none text-ink tracking-tight relative">
          Bb
        </span>
      </div>
      <div className="font-display text-[28px] leading-none text-ink tracking-[0.06em]">
        Bel Brows
      </div>
      <div className="mt-1.5 text-[9px] uppercase tracking-[0.34em] text-sub">
        Centro Estética
      </div>
    </div>
  );
}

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
      {/* Panel editorial izquierdo con fotografía de nicho spa + brisa botánica + texto cinético */}
      <section className="relative hidden lg:flex flex-col justify-between overflow-hidden px-12 xl:px-14 py-11 bg-[#efe8e2]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-spa-niche.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
        />
        {/* Velo editorial suave a la izquierda para contraste AAA del texto */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#f6f1ee]/95 via-[#f6f1ee]/65 to-transparent" />
        <div className="pointer-events-none absolute -left-24 top-20 w-96 h-96 rounded-full bg-apricot-soft/40 blur-3xl animate-aurora-slow" />

        {/* Ramitas botánicas sutiles con movimiento de brisa */}
        <BotanicalSprig className="pointer-events-none absolute -top-2 -left-2 w-32 h-36 text-plum/45 animate-leaf-sway" />
        <BotanicalSprig className="pointer-events-none absolute bottom-4 right-8 w-36 h-40 text-plum/40 animate-leaf-sway" />

        <div className="relative flex items-center justify-between text-[10px] uppercase tracking-[0.28em] text-sub">
          <span>Panel interno</span>
          <span>América/Lima · UTC−5</span>
        </div>

        <div className="relative max-w-lg space-y-6">
          <div className="eyebrow animate-fade-up">Bienvenida</div>
          <h2 className="font-display text-5xl xl:text-[3.6rem] leading-[1.06] text-ink">
            <span className="block overflow-hidden">
              <span className="block animate-text-reveal">Belleza consciente.</span>
            </span>
            <span className="block overflow-hidden mt-1">
              <span
                className="block animate-text-reveal animate-title-shimmer"
                style={{ animationDelay: "140ms" }}
              >
                Tu espacio de calma.
              </span>
            </span>
          </h2>
          <p
            className="text-[15px] leading-relaxed text-body-strong max-w-sm font-normal animate-fade-up"
            style={{ animationDelay: "240ms" }}
          >
            Gestión intuitiva para tu centro de estética, spa y bienestar.
          </p>
          <div
            className="flex flex-wrap gap-2.5 pt-1 text-[10px] uppercase tracking-[0.16em] text-body-strong animate-fade-up"
            style={{ animationDelay: "320ms" }}
          >
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-card/80 backdrop-blur-sm border border-plum/15 shadow-soft">
              <Leaf strokeWidth={1.4} className="w-3.5 h-3.5 text-plum" /> Salón &amp; Spa
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-card/80 backdrop-blur-sm border border-plum/15 shadow-soft">
              <Gem strokeWidth={1.4} className="w-3.5 h-3.5 text-plum" /> Micropigmentación
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-card/80 backdrop-blur-sm border border-plum/15 shadow-soft">
              <CalendarHeart strokeWidth={1.4} className="w-3.5 h-3.5 text-plum" /> Experiencias más serenas
            </span>
          </div>
        </div>

        <div className="relative flex items-center gap-4 text-[11px] uppercase tracking-[0.28em] text-ink">
          <span className="font-display tracking-[0.22em]">BELBROWS PRO</span>
          <span className="h-px flex-1 bg-plum/20" />
        </div>
      </section>

      {/* Panel derecho: Tarjeta arquitectónica en arco (Desktop y Móvil) */}
      <section className="relative flex items-center justify-center px-4 py-8 sm:p-10 overflow-hidden bg-[#faf6f3]">
        {/* Fondo sutil del spa también en móvil (< lg) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-spa-niche.jpg"
          alt=""
          aria-hidden="true"
          className="lg:hidden pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
        />
        <div className="lg:hidden pointer-events-none absolute inset-0 bg-gradient-to-b from-[#faf6f3]/80 via-[#faf6f3]/75 to-[#f6f1ee]/90" />

        <div className="relative z-10 w-full max-w-[420px]">
          {/* Marco exterior doble en forma de arco */}
          <div
            className={`p-2 rounded-t-[185px] rounded-b-[34px] border border-line-strong/80 bg-card/65 backdrop-blur-sm shadow-float animate-fade-up ${
              error ? "animate-error-shake" : ""
            }`}
          >
            <div className="relative rounded-t-[176px] rounded-b-[28px] bg-card border border-line px-6 sm:px-9 pt-10 pb-7 space-y-6 overflow-hidden">
              {/* Ramita botánica en la curva superior derecha del arco */}
              <BotanicalSprig className="pointer-events-none absolute -top-2 -right-3 w-24 h-28 text-plum/30 rotate-12 animate-leaf-sway" />

              <BelBrowsMonogram />

              <div className="space-y-1 pt-1">
                <div className="eyebrow">Acceso</div>
                <h1 className="font-display text-3xl font-normal tracking-tight text-ink">
                  Inicia sesión
                </h1>
                <p className="text-xs text-sub">Panel administrativo · Dueña y Recepción</p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-username"
                    className="text-[10px] uppercase tracking-[0.2em] text-sub block"
                  >
                    Usuario
                  </label>
                  <div className="relative">
                    <User
                      strokeWidth={1.5}
                      className="w-4 h-4 text-mute absolute left-4 top-1/2 -translate-y-1/2"
                    />
                    <input
                      id="login-username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Ingresa tu usuario"
                      className="w-full pl-10 pr-4 py-3 rounded-full bg-paper border border-line focus:border-plum focus:bg-card focus:ring-4 focus:ring-plum/10 text-sm text-ink outline-none transition"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-password"
                    className="text-[10px] uppercase tracking-[0.2em] text-sub block"
                  >
                    Contraseña
                  </label>
                  <div className="relative">
                    <Lock
                      strokeWidth={1.5}
                      className="w-4 h-4 text-mute absolute left-4 top-1/2 -translate-y-1/2"
                    />
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-10 pr-11 py-3 rounded-full bg-paper border border-line focus:border-plum focus:bg-card focus:ring-4 focus:ring-plum/10 text-sm text-ink outline-none transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ocultar contraseña" : "Ver contraseña"}
                      title={showPassword ? "Ocultar contraseña" : "Ver contraseña"}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-mute hover:text-plum transition cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff strokeWidth={1.5} className="w-4 h-4" />
                      ) : (
                        <Eye strokeWidth={1.5} className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="group w-full py-3.5 px-5 rounded-full bg-plum hover:bg-plum-soft disabled:opacity-60 text-paper text-sm tracking-[0.04em] transition flex items-center justify-between gap-2 cursor-pointer shadow-soft"
                >
                  {loading ? (
                    <>
                      <span>Verificando acceso…</span>
                      <Loader2 className="w-4 h-4 animate-spin" />
                    </>
                  ) : (
                    <>
                      <span>Ingresar al panel</span>
                      <ArrowRight
                        strokeWidth={1.5}
                        className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1"
                      />
                    </>
                  )}
                </button>
              </form>

              <PwaInstallButton />

              <div className="pt-1 text-center text-[9px] uppercase tracking-[0.26em] text-mute">
                Acceso exclusivo · America/Lima UTC−5
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
