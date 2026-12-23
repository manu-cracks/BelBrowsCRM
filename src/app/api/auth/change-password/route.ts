import { NextResponse } from "next/server";
import { hashPassword, requireSession, verifyPassword } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { recordAuditLog } from "@/lib/audit";

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
    const body = (await request.json().catch(() => null)) as {
      currentPassword?: string;
      newPassword?: string;
    } | null;

    const currentPassword = String(body?.currentPassword ?? "");
    const newPassword = String(body?.newPassword ?? "");

    if (!currentPassword || !newPassword) {
      return NextResponse.json(
        { error: "Ingresa tu contraseña actual y la nueva contraseña." },
        { status: 400 }
      );
    }
    if (newPassword.length < 10 || newPassword.length > 128) {
      return NextResponse.json(
        { error: "La nueva contraseña debe tener entre 10 y 128 caracteres." },
        { status: 400 }
      );
    }
    if (newPassword === currentPassword) {
      return NextResponse.json(
        { error: "La nueva contraseña debe ser diferente a la actual." },
        { status: 400 }
      );
    }

    const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ? LIMIT 1")
      .bind(user.id)
      .first<{ password_hash: string }>();
    if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
      return NextResponse.json({ error: "La contraseña actual es incorrecta." }, { status: 401 });
    }

    const nextHash = await hashPassword(newPassword);
    await env.DB.prepare(
      "UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?"
    )
      .bind(nextHash, user.id)
      .run();

    await recordAuditLog(env.DB, {
      userId: user.id,
      action: "auth.change_password",
      entityType: "users",
      entityId: user.id,
      request,
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.startsWith("NO_AUTORIZADO")) {
      return NextResponse.json({ error: "No autenticado." }, { status: 401 });
    }
    if (msg.startsWith("PROHIBIDO")) {
      return NextResponse.json({ error: "Sin permisos." }, { status: 403 });
    }
    return NextResponse.json({ error: "Error actualizando contraseña." }, { status: 500 });
  }
}
