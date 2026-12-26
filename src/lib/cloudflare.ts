import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface AppEnv {
  DB: D1Database;
  BELL_PRO_KV: KVNamespace;
  MEDIA?: R2Bucket;
  SESSION_SECRET?: string;
  ENCRYPTION_KEY?: string;
  META_APP_SECRET?: string;
  APIPERU_TOKEN?: string;
  DNI_API_TOKEN?: string;
  DNI_API_URL?: string;
  DNI_FALLBACK_API_TOKEN?: string;
  DNI_FALLBACK_API_URL?: string;
}

export async function getAppCloudflareContext(): Promise<{ env: AppEnv; ctx: ExecutionContext }> {
  const { env, ctx } = await getCloudflareContext({ async: true });
  const typed = env as unknown as AppEnv;
  if (!typed.DB) {
    throw new Error("Binding DB (Cloudflare D1) no disponible.");
  }
  return { env: typed, ctx };
}

export async function getAppEnv(): Promise<AppEnv> {
  const { env } = await getAppCloudflareContext();
  return env;
}
