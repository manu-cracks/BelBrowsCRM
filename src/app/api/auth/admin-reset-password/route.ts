import { NextResponse } from "next/server";
import { hashPassword, requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { recordAuditLog } from "@/lib/audit";
import { AppError, handleApiError } from "@/lib/http-error";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    const actor = await requireSession(["admin"], env.SESSION_SECRET, env.DB);

    // Superadmin puede restablecer admin y recepcionista; Admin solo recepcionista
    const whereClause =
      actor.role === "superadmin"
        ? "WHERE role IN ('admin', 'recepcionista')"
        : "WHERE role = 'recepcionista'";

    const res = await env.DB.prepare(
      `SELECT id, username, full_name, role, is_active, updated_at
       FROM users
       ${whereClause}
       ORDER BY role ASC, username ASC`
    ).all<{
      id: string;
      username: string;
      full_name: string;
      role: string;
      is_active: number;
      updated_at: string;
    }>();

    return NextResponse.json({ users: res.results ?? [] });
  } catch (err) {
    return handleApiError(err, "auth.admin_reset.get", request, "Error consultando cuentas de personal.");
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const admin = await requireSession(["admin"], env.SESSION_SECRET, env.DB);
    const body = (await request.json().catch(() => null)) as {
      targetUserId?: string;
      newPassword?: string;
    } | null;

    const targetUserId = String(body?.targetUserId || "").trim();
    const newPassword = String(body?.newPassword || "");

    if (!targetUserId) {
      throw new AppError("Selecciona la cuenta de usuario a restablecer.", 400);
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      throw new AppError("La nueva contraseña debe tener entre 8 y 128 caracteres.", 400);
    }

    const target = await env.DB.prepare(
      "SELECT id, username, full_name, role FROM users WHERE id = ? LIMIT 1"
    )
      .bind(targetUserId)
      .first<{ id: string; username: string; full_name: string; role: string }>();

    if (!target) {
      throw new AppError("Usuario no encontrado.", 404);
    }
    if (target.role === "superadmin") {
      throw new AppError("No se puede restablecer un Superadmin desde este panel.", 403);
    }
    if (target.role === "admin" && admin.role !== "superadmin") {
      throw new AppError("Solo el Superadmin puede restablecer la clave de Admin.", 403);
    }

    const nextHash = await hashPassword(newPassword);
    await env.DB.prepare(
      "UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?"
    )
      .bind(nextHash, target.id)
      .run();

    await recordAuditLog(env.DB, {
      userId: admin.id,
      action: "auth.admin_reset_password",
      entityType: "users",
      entityId: target.id,
      details: { targetUsername: target.username, targetName: target.full_name },
      request,
    });

    return NextResponse.json({
      success: true,
      targetUsername: target.username,
      targetName: target.full_name,
    });
  } catch (err) {
    return handleApiError(err, "auth.admin_reset.post", request, "Error restableciendo contraseña.");
  }
}
