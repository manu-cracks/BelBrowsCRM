// Cifrado y firmas con Web Crypto. Basado en wacrm (MIT, © 2026 Arnas Donauskas).
const encoder = new TextEncoder();

const toHex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

const fromHex = (hex: string) =>
  new Uint8Array((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));

async function aesKey(keyHex: string | undefined): Promise<CryptoKey> {
  if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error("ENCRYPTION_KEY debe tener 64 caracteres hexadecimales.");
  }
  return crypto.subtle.importKey("raw", fromHex(keyHex), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(plain: string, keyHex: string | undefined): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await aesKey(keyHex),
    encoder.encode(plain)
  );
  return `${toHex(iv)}:${toHex(data)}`;
}

export async function decryptSecret(stored: string, keyHex: string | undefined): Promise<string> {
  const [iv, data] = stored.split(":");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromHex(iv) },
    await aesKey(keyHex),
    fromHex(data ?? "")
  );
  return new TextDecoder().decode(plain);
}

/** Verifica x-hub-signature-256. Sin secreto configurado se rechaza todo. */
export async function verifyMetaSignature(
  rawBody: string,
  header: string | null,
  appSecrets: string | undefined
): Promise<boolean> {
  const match = header?.match(/^sha256=([0-9a-f]{64})$/);
  if (!match) return false;
  const signature = fromHex(match[1]);
  for (const secret of (appSecrets ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    if (await crypto.subtle.verify("HMAC", key, signature, encoder.encode(rawBody))) return true;
  }
  return false;
}
