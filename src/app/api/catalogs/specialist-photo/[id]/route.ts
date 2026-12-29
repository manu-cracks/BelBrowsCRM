import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { recordAuditLog } from "@/lib/audit";
import { AppError, handleApiError } from "@/lib/http-error";

export const SPECIALIST_PHOTO_KV_KEY = "specialists:photos_v1";
const MAX_BYTES = 512 * 1024; // 512 KB máx. (WebP 400x400 pesa ~15-30 KB)

async function readPhotoIndex(kv: KVNamespace | undefined): Promise<Record<string, number>> {
  if (!kv) return {};
  try {
    const raw = (await kv.get(SPECIALIST_PHOTO_KV_KEY, "json")) as Record<string, number> | null;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

async function writePhotoIndex(
  kv: KVNamespace | undefined,
  map: Record<string, number>
): Promise<void> {
  if (!kv) return;
  try {
    await kv.put(SPECIALIST_PHOTO_KV_KEY, JSON.stringify(map));
  } catch {
    // No bloquear
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
    const { id } = await context.params;
    const cleanId = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "");
    if (!cleanId) {
      return NextResponse.json({ error: "ID inválido." }, { status: 400 });
    }

    const r2Key = `specialists/${cleanId}.webp`;
    if (env.MEDIA) {
      const obj = await env.MEDIA.get(r2Key);
      if (obj) {
        const headers = new Headers();
        headers.set("Content-Type", obj.httpMetadata?.contentType || "image/webp");
        headers.set("Cache-Control", "private, max-age=86400");
        return new NextResponse(obj.body, { status: 200, headers });
      }
    }

    return NextResponse.json({ error: "Foto no encontrada." }, { status: 404 });
  } catch (err) {
    return handleApiError(err, "catalogs.specialist_photo.get", request, "Error obteniendo foto.");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin"], env.SESSION_SECRET, env.DB);
    const { id } = await context.params;
    const cleanId = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "");
    if (!cleanId) {
      throw new AppError("ID de especialista inválido.", 400);
    }

    if (!env.MEDIA) {
      throw new AppError("Almacenamiento R2 (MEDIA) no disponible en este entorno.", 503);
    }

    const exists = await env.DB.prepare("SELECT id, full_name FROM specialists WHERE id = ?")
      .bind(cleanId)
      .first<{ id: string; full_name: string }>();
    if (!exists) {
      throw new AppError("Especialista no encontrada.", 404);
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new AppError("Adjunta una imagen válida.", 400);
    }
    if (file.size <= 0 || file.size > MAX_BYTES) {
      throw new AppError("La foto comprimida no puede superar 500 KB.", 400);
    }
    const contentType = file.type || "image/webp";
    if (!["image/webp", "image/jpeg", "image/png"].includes(contentType)) {
      throw new AppError("Formato no soportado (usa WebP, JPG o PNG).", 400);
    }

    const bytes = await file.arrayBuffer();
    const r2Key = `specialists/${cleanId}.webp`;
    await env.MEDIA.put(r2Key, bytes, {
      httpMetadata: { contentType },
    });

    const version = Date.now();
    const idx = await readPhotoIndex(env.BELL_PRO_KV);
    idx[cleanId] = version;
    await writePhotoIndex(env.BELL_PRO_KV, idx);

    await recordAuditLog(env.DB, {
      userId: user.id,
      action: "catalogs.upload_specialist_photo",
      entityType: "specialists",
      entityId: cleanId,
      details: { full_name: exists.full_name, bytes: file.size, r2Key },
      request,
    });

    return NextResponse.json({
      success: true,
      photoUrl: `/api/catalogs/specialist-photo/${cleanId}?v=${version}`,
    });
  } catch (err) {
    return handleApiError(
      err,
      "catalogs.specialist_photo.post",
      request,
      "Error subiendo foto de perfil."
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin"], env.SESSION_SECRET, env.DB);
    const { id } = await context.params;
    const cleanId = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "");
    if (!cleanId) {
      throw new AppError("ID inválido.", 400);
    }

    if (env.MEDIA) {
      await env.MEDIA.delete(`specialists/${cleanId}.webp`).catch(() => undefined);
    }
    const idx = await readPhotoIndex(env.BELL_PRO_KV);
    if (cleanId in idx) {
      delete idx[cleanId];
      await writePhotoIndex(env.BELL_PRO_KV, idx);
    }

    await recordAuditLog(env.DB, {
      userId: user.id,
      action: "catalogs.delete_specialist_photo",
      entityType: "specialists",
      entityId: cleanId,
      request,
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    return handleApiError(err, "catalogs.specialist_photo.delete", request, "Error eliminando foto.");
  }
}
