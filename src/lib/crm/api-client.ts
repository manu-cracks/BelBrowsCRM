export async function api<T>(
  url: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal
): Promise<T> {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    signal,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.status === 401 && typeof window !== "undefined") {
    window.location.href = "/login";
    throw new Error("Tu sesión expiró. Redirigiendo al inicio de sesión...");
  }
  if (!res.ok) throw new Error(data.error || "No se pudo completar la acción.");
  return data;
}
