import { cookies } from "next/headers";
import type { SessionUser, UserRole } from "./types";

export const SESSION_COOKIE_NAME = "bell_pro_session";
const SESSION_TTL_SECONDS = 60 * 60 * 14; // 14 horas (cubre jornada completa)

const devKeyHolder = globalThis as typeof globalThis & { __belbrowsDevKey?: string };

function getSessionSecret(envSecret?: string): string {
  const configured = (envSecret || process.env.SESSION_SECRET || "").trim();
  if (configured.length >= 32) {
    return configured;
  }
  if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {
    if (configured) return configured;
    devKeyHolder.__belbrowsDevKey ??= `${crypto.randomUUID()}${crypto.randomUUID()}`;
    return devKeyHolder.__belbrowsDevKey;
  }
  throw new Error(
    "CONFIG_ERROR: SESSION_SECRET no está configurado o tiene menos de 32 caracteres."
  );
}

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 100000;
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${iterations}$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  const actual = new Uint8Array(bits);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual[i] ^ expected[i];
  }
  return diff === 0;
}

async function getHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signSessionToken(
  user: Omit<SessionUser, "exp">,
  envSecret?: string
): Promise<string> {
  const payload: SessionUser = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const payloadB64 = toBase64Url(payloadBytes);
  const key = await getHmacKey(getSessionSecret(envSecret));
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifySessionToken(
  token: string | undefined | null,
  envSecret?: string
): Promise<SessionUser | null> {
  if (!token || !token.includes(".")) return null;
  try {
    const [payloadB64, sigB64] = token.split(".");
    if (!payloadB64 || !sigB64) return null;
    const key = await getHmacKey(getSessionSecret(envSecret));
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes as BufferSource,
      new TextEncoder().encode(payloadB64)
    );
    if (!valid) return null;
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as SessionUser;
    if (!decoded || !decoded.id || !decoded.role) return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    if (
      decoded.role !== "superadmin" &&
      decoded.role !== "admin" &&
      decoded.role !== "recepcionista"
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export async function getServerSession(envSecret?: string): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(raw, envSecret);
}

export async function requireSession(
  allowedRoles?: UserRole[],
  envSecret?: string,
  db?: D1Database
): Promise<SessionUser> {
  const session = await getServerSession(envSecret);
  if (!session) {
    throw new Error("NO_AUTORIZADO: Debes iniciar sesión.");
  }

  let effectiveSession = session;
  if (db) {
    const dbUser = await db
      .prepare("SELECT role, is_active, full_name FROM users WHERE id = ? LIMIT 1")
      .bind(session.id)
      .first<{ role: UserRole; is_active: number; full_name: string }>();
    if (!dbUser || dbUser.is_active !== 1) {
      throw new Error("NO_AUTORIZADO: Cuenta inactiva o revocada.");
    }
    if (
      dbUser.role !== "superadmin" &&
      dbUser.role !== "admin" &&
      dbUser.role !== "recepcionista"
    ) {
      throw new Error("NO_AUTORIZADO: Rol inválido.");
    }
    effectiveSession = {
      ...session,
      role: dbUser.role,
      full_name: dbUser.full_name || session.full_name,
    };
  }

  // superadmin tiene acceso total absoluto a cualquier ruta del sistema
  if (
    allowedRoles &&
    effectiveSession.role !== "superadmin" &&
    !allowedRoles.includes(effectiveSession.role)
  ) {
    throw new Error("PROHIBIDO: No tienes permisos para esta acción.");
  }
  return effectiveSession;
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
