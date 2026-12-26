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

function LeftOrganicWaves() {
  return (
    <svg
      viewBox="0 0 800 900"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      {/* Onda orgánica superior izquierda (tono blush cálido + trazo blanco fino) */}
      <path
        d="M0 0 H315 C280 120, 210 190, 115 245 C65 275, 25 320, 0 385 Z"
        fill="#e7d1ca"
        fillOpacity="0.88"
      />
      <path
        d="M0 0 H245 C215 95, 165 155, 85 205 C45 230, 18 265, 0 315 Z"
        fill="#f1e2dc"
        fillOpacity="0.65"
      />
      <path
        d="M342 0 C304 135, 224 212, 122 268 C70 296, 28 345, 0 412"
        fill="none"
        stroke="#fffdfb"
        strokeWidth="1.6"
        strokeOpacity="0.85"
      />

      {/* Onda suave inferior izquierda */}
      <path
        d="M0 570 C85 590, 170 635, 210 705 C235 750, 225 820, 165 900 H0 Z"
        fill="#efe1da"
        fillOpacity="0.86"
      />
      <path
        d="M0 550 C96 572, 188 622, 228 698 C254 748, 242 822, 182 900"
        fill="none"
        stroke="#fffdfb"
        strokeWidth="1.5"
        strokeOpacity="0.8"
      />

      {/* Onda orgánica inferior derecha (detrás de la rama botánica derecha) */}
      <path
        d="M800 575 C700 635, 610 720, 520 825 C490 860, 465 885, 445 900 H800 Z"
        fill="#ebd5cd"
        fillOpacity="0.92"
      />
      <path
        d="M800 545 C685 612, 592 702, 495 815 C464 852, 438 880, 416 900"
        fill="none"
        stroke="#fffdfb"
        strokeWidth="1.8"
        strokeOpacity="0.88"
      />
    </svg>
  );
}

function BelBrowsLogo() {
  return (
    <div className="flex justify-center select-none animate-fade-up">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/belbrows-logo-plum.png"
        alt="Bel Brows Centro Estética"
        width={227}
        height={149}
        className="w-44 sm:w-48 h-auto object-contain"
      />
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
      const data = (await res.json()) as { error?: string; user?: { role?: string } };
      if (!res.ok) {
        setError(data.error || "No se pudo iniciar sesión.");
        return;
      }
      router.push(data.user?.role === "recepcionista" ? "/dashboard/agenda" : "/dashboard");
      router.refresh();
    } catch {
      setError("Error de conexión con el servidor.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.14fr_1fr] bg-[#fbf8f5]">
      {/* Panel editorial izquierdo: nicho spa + ondas blush + ilustraciones botánicas originales + texto cinético */}
      <section className="relative hidden lg:flex flex-col justify-between overflow-hidden px-12 xl:px-14 py-7 bg-[#efe8e2]">
        {/* Fotografía de nicho spa */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-spa-niche.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right"
        />

        {/* Velo cálido suave a la izquierda para contraste AAA del titular sin tapar el nicho */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#f6efe9]/90 via-[#f6efe9]/52 to-transparent" />
        <div className="pointer-events-none absolute -left-24 top-24 w-96 h-96 rounded-full bg-apricot-soft/30 blur-3xl animate-aurora-slow" />

        {/* Ondas orgánicas blush con líneas blancas del diseño oficial */}
        <LeftOrganicWaves />

        {/* 4 ilustraciones botánicas exactas en PNG transparente con movimiento suave */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-leaf-tl.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-16 w-20 xl:w-24 h-auto animate-leaf-sway"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-leaf-tr.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-16 w-24 xl:w-28 h-auto animate-leaf-sway"
          style={{ animationDelay: "1.4s" }}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-leaf-bl.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute left-0 bottom-6 w-20 xl:w-24 h-auto animate-leaf-sway"
          style={{ animationDelay: "0.8s" }}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-leaf-br.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute right-2 bottom-0 w-36 xl:w-40 h-auto animate-leaf-sway"
          style={{ animationDelay: "2s" }}
        />

        {/* Cabecera editorial animada */}
        <div className="relative z-10 flex items-center justify-between text-xs xl:text-[13px] font-medium uppercase tracking-[0.28em] text-[#4b3546]">
          <span className="overflow-hidden">
            <span className="inline-block animate-text-reveal animate-title-shimmer">
              Panel interno
            </span>
          </span>
          <span className="overflow-hidden">
            <span
              className="inline-block animate-text-reveal"
              style={{ animationDelay: "90ms" }}
            >
              América/Lima · UTC−5
            </span>
          </span>
        </div>

        {/* Titular cinético editorial */}
        <div className="relative z-10 max-w-md xl:max-w-lg space-y-5 my-auto pt-28 pb-12 pl-2">
          <div className="overflow-hidden">
            <div className="inline-flex items-center gap-3 text-[15px] xl:text-[17px] font-medium uppercase tracking-[0.32em] text-plum animate-text-reveal">
              <span className="h-[1.5px] w-7 bg-plum/60" aria-hidden="true" />
              <span className="animate-title-shimmer">Bienvenida</span>
            </div>
          </div>
          <h2 className="font-display text-[2.65rem] xl:text-[3.2rem] leading-[1.08] text-ink">
            <span className="block overflow-hidden">
              <span
                className="block animate-text-reveal"
                style={{ animationDelay: "100ms" }}
              >
                Belleza consciente.
              </span>
            </span>
            <span className="block overflow-hidden mt-1">
              <span
                className="block animate-text-reveal animate-title-shimmer"
                style={{ animationDelay: "220ms" }}
              >
                Tu espacio de calma.
              </span>
            </span>
          </h2>
          <p
            className="text-[15px] leading-relaxed text-[#4b3847] max-w-sm font-normal animate-fade-up"
            style={{ animationDelay: "320ms" }}
          >
            Gestión intuitiva para tu centro de estética, spa y bienestar.
          </p>
          <div
            className="flex flex-wrap gap-2 pt-1 text-[10px] uppercase tracking-[0.15em] text-[#4b3847] animate-fade-up"
            style={{ animationDelay: "400ms" }}
          >
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#fffdfb]/88 backdrop-blur-sm border border-[#d9cdc8] shadow-soft">
              <Leaf strokeWidth={1.4} className="w-3.5 h-3.5 text-plum" /> Salón &amp; Spa
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#fffdfb]/88 backdrop-blur-sm border border-[#d9cdc8] shadow-soft">
              <Gem strokeWidth={1.4} className="w-3.5 h-3.5 text-plum" /> Micropigmentación
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#fffdfb]/88 backdrop-blur-sm border border-[#d9cdc8] shadow-soft">
              <CalendarHeart strokeWidth={1.4} className="w-3.5 h-3.5 text-plum" /> Experiencias más serenas
            </span>
          </div>
        </div>

        {/* Pie editorial */}
        <div className="relative z-10 flex items-center gap-4 text-[11px] uppercase tracking-[0.28em] text-ink">
          <span className="font-display tracking-[0.22em]">BELBROWS PRO</span>
          <span className="h-px flex-1 bg-plum/20" />
        </div>
      </section>

      {/* Panel derecho: Tarjeta arquitectónica en arco con doble borde fino y rama botánica oficial */}
      <section className="relative flex items-center justify-center px-4 py-8 sm:p-10 overflow-hidden bg-[#fbf8f5]">
        {/* Fondo sutil del spa también en móvil (< lg) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-spa-niche.jpg"
          alt=""
          aria-hidden="true"
          className="lg:hidden pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
        />
        <div className="lg:hidden pointer-events-none absolute inset-0 bg-gradient-to-b from-[#fbf8f5]/82 via-[#fbf8f5]/76 to-[#f6f1ee]/92" />

        <div className="relative z-10 w-full max-w-[430px]">
          {/* Marco exterior doble en forma de arco */}
          <div
            className={`relative p-[7px] rounded-t-[210px] rounded-b-[30px] border border-[#d5c8c4] bg-[#fffdfb]/60 backdrop-blur-sm shadow-[0_24px_60px_-28px_rgba(45,26,43,0.18)] animate-fade-up ${
              error ? "animate-error-shake" : ""
            }`}
          >
            {/* Rama botánica exacta sobre la curva superior derecha del arco */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/login-leaf-arch.png"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute top-4 right-2 sm:right-3 z-20 w-24 sm:w-28 h-auto animate-leaf-sway"
            />

            <div className="relative rounded-t-[202px] rounded-b-[24px] bg-[#fffdfb] border border-[#dfd3cf] px-6 sm:px-9 pt-12 pb-7 space-y-6 overflow-hidden">
              <BelBrowsLogo />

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
                      placeholder="Ej. admin@belbrows.pe"
                      className="w-full pl-10 pr-4 py-3 rounded-full bg-[#f6f1ed] border border-[#e3d9d5] focus:border-plum focus:bg-[#fffdfb] focus:ring-4 focus:ring-plum/10 text-sm text-ink outline-none transition"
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
                      className="w-full pl-10 pr-11 py-3 rounded-full bg-[#f6f1ed] border border-[#e3d9d5] focus:border-plum focus:bg-[#fffdfb] focus:ring-4 focus:ring-plum/10 text-sm text-ink outline-none transition"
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
