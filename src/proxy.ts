import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "./lib/auth";
import { getAppEnv } from "./lib/cloudflare";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

function withSecurityHeaders(response: NextResponse, pathname: string): NextResponse {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(k, v);
  }
  if (pathname.startsWith("/api/") && !pathname.endsWith("/media")) {
    response.headers.set("Cache-Control", "no-store, private");
  }
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon.ico") ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/images/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname === "/offline" ||
    pathname === "/offline.html" ||
    pathname === "/api/health" ||
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/logout" ||
    // Meta no tiene sesión; la ruta valida su propia firma.
    pathname === "/api/crm/whatsapp/webhook"
  ) {
    return withSecurityHeaders(NextResponse.next(), pathname);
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
    return withSecurityHeaders(NextResponse.redirect(new URL(target, request.url)), pathname);
  }

  if (pathname === "/login") {
    if (session) {
      return withSecurityHeaders(NextResponse.redirect(new URL("/dashboard", request.url)), pathname);
    }
    return withSecurityHeaders(NextResponse.next(), pathname);
  }

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return withSecurityHeaders(
        NextResponse.json(
          { error: "No autenticado. Inicia sesión para continuar." },
          { status: 401 }
        ),
        pathname
      );
    }
    return withSecurityHeaders(NextResponse.redirect(new URL("/login", request.url)), pathname);
  }

  return withSecurityHeaders(NextResponse.next(), pathname);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|images/|manifest\\.webmanifest|sw\\.js|offline|offline\\.html).*)"],
};
