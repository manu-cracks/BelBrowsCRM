import { NextResponse } from "next/server";
import {
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { recordAuditLog } from "@/lib/audit";
import { handleApiError } from "@/lib/http-error";

const LOGIN_MAX_ATTEMPTS_ACCOUNT = 5;
const LOGIN_MAX_ATTEMPTS_IP = 25;
const LOGIN_WINDOW_SECONDS = 15 * 60; // 15 minutos
const USERNAME_ALLOWED_RE = /^[a-z0-9._@+-]{2,80}$/;
// Digest sintético PBKDF2 para igualar tiempo de respuesta cuando el usuario no existe
const SYNTHETIC_PBKDF2_RECORD = [
  "pbkdf2",
  "100000",
  "00112233445566778899aabbccddeeff",
  "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
].join("$");

export async function POST(request: Request) {
  try {
    const contentLength = Number(request.headers.get("content-length") || "0");
    if (contentLength > 2048) {
      return NextResponse.json({ error: "Solicitud demasiado grande." }, { status: 413 });
    }

    const body = (await request.json().catch(() => null)) as {
      username?: string;
      password?: string;
    } | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
    }
    const username = String(body.username || "").trim().toLowerCase().slice(0, 80);
    const password = String(body.password || "");

    if (!username || !password || password.length > 128) {
      return NextResponse.json(
        { error: "Ingresa usuario y contraseña válidos." },
        { status: 400 }
      );
    }
    if (!USERNAME_ALLOWED_RE.test(username)) {
      return NextResponse.json({ error: "Credenciales inválidas." }, { status: 401 });
    }

    const env = await getAppEnv();
    const ip =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown";
    const rlKey = `rl:login:${ip}:${username}`;
    const rlIpKey = `rl:login_ip:${ip}`;

    if (env.BELL_PRO_KV) {
      try {
        const [rawCount, rawIpCount] = await Promise.all([
          env.BELL_PRO_KV.get(rlKey),
          env.BELL_PRO_KV.get(rlIpKey),
        ]);
        const attempts = rawCount ? Number(rawCount) : 0;
        const ipAttempts = rawIpCount ? Number(rawIpCount) : 0;
        if (attempts >= LOGIN_MAX_ATTEMPTS_ACCOUNT || ipAttempts >= LOGIN_MAX_ATTEMPTS_IP) {
          await recordAuditLog(env.DB, {
            action: "auth.login_rate_limited",
            details: { username, attempts, ipAttempts },
            request,
          });
          return NextResponse.json(
            { error: "Demasiados intentos fallidos. Espera 15 minutos e intenta nuevamente." },
            { status: 429, headers: { "Retry-After": String(LOGIN_WINDOW_SECONDS) } }
          );
        }
      } catch {
        // No bloquear login si KV tiene fallo transitorio
      }
    }

    const user = await env.DB.prepare(
      "SELECT id, username, full_name, password_hash, role, is_active FROM users WHERE LOWER(username) = ? LIMIT 1"
    )
      .bind(username)
      .first<{
        id: string;
        username: string;
        full_name: string;
        password_hash: string;
        role: "superadmin" | "admin" | "recepcionista";
        is_active: number;
      }>();

    let valid = false;
    if (user) {
      valid = (await verifyPassword(password, user.password_hash)) && user.is_active === 1;
    } else {
      await verifyPassword(password, SYNTHETIC_PBKDF2_RECORD);
    }

    if (!valid || !user) {
      if (env.BELL_PRO_KV) {
        try {
          const [prev, prevIp] = await Promise.all([
            env.BELL_PRO_KV.get(rlKey),
            env.BELL_PRO_KV.get(rlIpKey),
          ]);
          await Promise.all([
            env.BELL_PRO_KV.put(rlKey, String(Number(prev || "0") + 1), {
              expirationTtl: LOGIN_WINDOW_SECONDS,
            }),
            env.BELL_PRO_KV.put(rlIpKey, String(Number(prevIp || "0") + 1), {
              expirationTtl: LOGIN_WINDOW_SECONDS,
            }),
          ]);
        } catch {
          // Ignorar fallo de KV
        }
      }
      await recordAuditLog(env.DB, {
        userId: user?.id ?? null,
        action: "auth.login_failed",
        details: { username },
        request,
      });
      return NextResponse.json({ error: "Credenciales inválidas." }, { status: 401 });
    }

    if (env.BELL_PRO_KV) {
      await env.BELL_PRO_KV.delete(rlKey).catch(() => {});
    }

    const token = await signSessionToken(
      {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
      },
      env.SESSION_SECRET
    );

    await recordAuditLog(env.DB, {
      userId: user.id,
      action: "auth.login_success",
      entityType: "users",
      entityId: user.id,
      request,
    });

    const res = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
      },
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
    return res;
  } catch (err) {
    return handleApiError(err, "auth.login", request, "Error al iniciar sesión.");
  }
}
