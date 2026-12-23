import { describe, expect, it } from "vitest";
import {
  constantTimeEqual,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../auth";
import { decryptSecret, encryptSecret, verifyMetaSignature } from "../crm/crypto";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_AES_KEY = "a".repeat(64);

describe("auth & crypto", () => {
  it("hashea y verifica contraseñas con PBKDF2-SHA256", async () => {
    const hash = await hashPassword("MiClaveSegura!2026");
    expect(hash.startsWith("pbkdf2$100000$")).toBe(true);
    expect(await verifyPassword("MiClaveSegura!2026", hash)).toBe(true);
    expect(await verifyPassword("otra-clave", hash)).toBe(false);
  });

  it("firma y verifica tokens HMAC-SHA256 y rechaza firmas alteradas", async () => {
    const token = await signSessionToken(
      { id: "usr-1", username: "admin", full_name: "Dueña", role: "admin" },
      TEST_SECRET
    );
    const verified = await verifySessionToken(token, TEST_SECRET);
    expect(verified?.id).toBe("usr-1");
    expect(verified?.role).toBe("admin");

    const tampered = `${token.slice(0, -2)}xx`;
    expect(await verifySessionToken(tampered, TEST_SECRET)).toBeNull();
    expect(await verifySessionToken(token, "otra-clave-distinta-de-32-caracteres-minimo")).toBeNull();
  });

  it("compara strings en tiempo constante", () => {
    expect(constantTimeEqual("abc123", "abc123")).toBe(true);
    expect(constantTimeEqual("abc123", "abc124")).toBe(false);
    expect(constantTimeEqual("abc123", "abc")).toBe(false);
  });

  it("cifra y descifra secretos con AES-256-GCM", async () => {
    const enc = await encryptSecret("EAAG-meta-token", TEST_AES_KEY);
    expect(enc).not.toContain("EAAG");
    expect(await decryptSecret(enc, TEST_AES_KEY)).toBe("EAAG-meta-token");
  });

  it("verifica firma HMAC x-hub-signature-256 de Meta", async () => {
    const body = '{"entry":[]}';
    const secret = "meta-secret-123";
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
    const sigHex = Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, "0")).join("");

    expect(await verifyMetaSignature(body, `sha256=${sigHex}`, secret)).toBe(true);
    expect(await verifyMetaSignature(body, `sha256=${sigHex}`, "wrong-secret")).toBe(false);
    expect(await verifyMetaSignature(body, null, secret)).toBe(false);
  });
});
