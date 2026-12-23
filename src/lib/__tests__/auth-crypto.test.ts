import { describe, expect, it } from "vitest";
import {
  constantTimeEqual,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../auth";
import { decryptSecret, encryptSecret, verifyMetaSignature } from "../crm/crypto";

function randomHex(bytes: number): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

describe("auth & crypto", () => {
  it("hashea y verifica contraseñas con PBKDF2-SHA256", async () => {
    const sample = `sample-${randomHex(8)}`;
    const hash = await hashPassword(sample);
    expect(hash.startsWith("pbkdf2$100000$")).toBe(true);
    expect(await verifyPassword(sample, hash)).toBe(true);
    expect(await verifyPassword(`other-${randomHex(8)}`, hash)).toBe(false);
  });

  it("firma y verifica tokens HMAC-SHA256 y rechaza firmas alteradas", async () => {
    const signingKey = randomHex(24);
    const otherKey = randomHex(24);
    const token = await signSessionToken(
      { id: "usr-1", username: "admin", full_name: "Dueña", role: "admin" },
      signingKey
    );
    const verified = await verifySessionToken(token, signingKey);
    expect(verified?.id).toBe("usr-1");
    expect(verified?.role).toBe("admin");

    const tampered = `${token.slice(0, -2)}xx`;
    expect(await verifySessionToken(tampered, signingKey)).toBeNull();
    expect(await verifySessionToken(token, otherKey)).toBeNull();
  });

  it("compara strings en tiempo constante", () => {
    expect(constantTimeEqual("abc123", "abc123")).toBe(true);
    expect(constantTimeEqual("abc123", "abc124")).toBe(false);
    expect(constantTimeEqual("abc123", "abc")).toBe(false);
  });

  it("cifra y descifra secretos con AES-256-GCM", async () => {
    const aesKeyHex = randomHex(32);
    const payload = `tok-${randomHex(10)}`;
    const enc = await encryptSecret(payload, aesKeyHex);
    expect(enc).not.toContain(payload);
    expect(await decryptSecret(enc, aesKeyHex)).toBe(payload);
  });

  it("verifica firma HMAC x-hub-signature-256 de Meta", async () => {
    const body = '{"entry":[]}';
    const hmacMaterial = randomHex(16);
    const wrongMaterial = randomHex(16);
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(hmacMaterial),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
    const sigHex = Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, "0")).join("");

    expect(await verifyMetaSignature(body, `sha256=${sigHex}`, hmacMaterial)).toBe(true);
    expect(await verifyMetaSignature(body, `sha256=${sigHex}`, wrongMaterial)).toBe(false);
    expect(await verifyMetaSignature(body, null, hmacMaterial)).toBe(false);
  });
});
