import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface AppEnv {
  DB: D1Database;
  BELL_PRO_KV: KVNamespace;
  SESSION_SECRET?: string;
}

export async function getAppEnv(): Promise<AppEnv> {
  const { env } = await getCloudflareContext({ async: true });
  const typed = env as unknown as AppEnv;
  if (!typed.DB) {
    throw new Error("Binding DB (Cloudflare D1) no disponible.");
  }
  return typed;
}
