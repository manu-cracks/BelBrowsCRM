import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "./lib/auth";
import { getAppEnv } from "./lib/cloudflare";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon.ico") ||
    pathname.startsWith("/icons/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname === "/offline" ||
    pathname === "/offline.html" ||
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/logout" ||
    // Meta no tiene sesión; la ruta valida su propia firma.
    pathname === "/api/crm/whatsapp/webhook"
  ) {
    return NextResponse.next();
  }

  let secret: string | undefined;
  try {
    const env = await getAppEnv();
    secret = env.SESSION_SECRET;
  } catch {
    secret = process.env.SESSION_SECRET;
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token, secret);

  // Ruta raíz: redirige directamente al inicio de sesión (o al dashboard si ya autenticó)
  if (pathname === "/") {
    const target = session ? "/dashboard" : "/login";
    return NextResponse.redirect(new URL(target, request.url));
  }

  if (pathname === "/login") {
    if (session) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    return NextResponse.next();
  }

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "No autenticado. Inicia sesión para continuar." },
        { status: 401 }
      );
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|manifest\\.webmanifest|sw\\.js|offline|offline\\.html).*)"],
};
