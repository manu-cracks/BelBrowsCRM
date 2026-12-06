import { NextResponse } from "next/server";
import {
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { username?: string; password?: string };
    const username = (body.username || "").trim().toLowerCase();
    const password = body.password || "";

    if (!username || !password) {
      return NextResponse.json(
        { error: "Ingresa usuario y contraseña." },
        { status: 400 }
      );
    }

    const env = await getAppEnv();
    const user = await env.DB.prepare(
      "SELECT id, username, full_name, password_hash, role, is_active FROM users WHERE LOWER(username) = ? LIMIT 1"
    )
      .bind(username)
      .first<{
        id: string;
        username: string;
        full_name: string;
        password_hash: string;
        role: "admin" | "recepcionista";
        is_active: number;
      }>();

    if (!user || user.is_active !== 1) {
      return NextResponse.json(
        { error: "Credenciales inválidas o cuenta inactiva." },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return NextResponse.json(
        { error: "Credenciales inválidas." },
        { status: 401 }
      );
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
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Error al iniciar sesión." },
      { status: 500 }
    );
  }
}
