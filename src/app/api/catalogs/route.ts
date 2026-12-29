import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getAppEnv } from "@/lib/cloudflare";
import { recordAuditLog } from "@/lib/audit";
import { AppError, handleApiError } from "@/lib/http-error";
import { isAdminRole, type SpecialistRecord } from "@/lib/types";
import { SPECIALIST_PHOTO_KV_KEY } from "@/app/api/catalogs/specialist-photo/[id]/route";
import {
  getCachedAttendanceSettings,
  getCachedBonusSettings,
  getCachedSalonConfig,
  getCachedServicesHierarchy,
  getCachedSpecialistsCatalog,
  invalidateKVKeys,
  KV_KEYS,
} from "@/lib/kv-cache";

export async function GET(request: Request) {
  try {
    const env = await getAppEnv();
    await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);

    const [salonConfig, attendanceSettings, bonusSettings, hierarchy, specialistsCatalog, allSpecsRes, photoIndex] =
      await Promise.all([
        getCachedSalonConfig(env),
        getCachedAttendanceSettings(env),
        getCachedBonusSettings(env),
        getCachedServicesHierarchy(env),
        getCachedSpecialistsCatalog(env),
        env.DB.prepare(
          "SELECT * FROM specialists ORDER BY is_active DESC, rotation_order ASC, full_name ASC"
        ).all<SpecialistRecord>(),
        env.BELL_PRO_KV
          ? env.BELL_PRO_KV.get(SPECIALIST_PHOTO_KV_KEY, "json")
              .then((v) => (v && typeof v === "object" ? (v as Record<string, number>) : {}))
              .catch(() => ({} as Record<string, number>))
          : Promise.resolve({} as Record<string, number>),
      ]);

    const attachPhoto = (sp: SpecialistRecord): SpecialistRecord => ({
      ...sp,
      photo_url: photoIndex[sp.id]
        ? `/api/catalogs/specialist-photo/${sp.id}?v=${photoIndex[sp.id]}`
        : null,
    });

    const enrichedActive = (specialistsCatalog.specialists || []).map(attachPhoto);
    const enrichedAll = (allSpecsRes.results || []).map(attachPhoto);

    return NextResponse.json({
      salonConfig,
      attendanceSettings,
      bonusSettings,
      ...hierarchy,
      ...specialistsCatalog,
      specialists: enrichedActive,
      allSpecialists: enrichedAll,
    });
  } catch (err) {
    return handleApiError(err, "catalogs.get", request, "Error cargando catálogos.");
  }
}

export async function POST(request: Request) {
  try {
    const env = await getAppEnv();
    const user = await requireSession(["admin", "recepcionista"], env.SESSION_SECRET, env.DB);
    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppError("Cuerpo de solicitud inválido.", 400);
    }
    const action = String(body.action || "");

    if (action === "update_salon_config") {
      if (!isAdminRole(user.role)) {
        return NextResponse.json({ error: "Solo admin puede editar configuración." }, { status: 403 });
      }
      await env.DB.prepare(
        `UPDATE salon_config
         SET business_name = ?, reference_advance_cents = ?, card_surcharge_pct = ?, updated_at = datetime('now')
         WHERE id = 1`
      )
        .bind(
          String(body.businessName || "Bell Pro System").trim(),
          Math.max(0, Math.round(Number(body.referenceAdvanceCents ?? 1000))),
          Math.max(0, Number(body.cardSurchargePct ?? 3.0))
        )
        .run();
      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SALON_CONFIG]);
      return NextResponse.json({ success: true });
    }

    if (action === "update_attendance_settings") {
      if (!isAdminRole(user.role)) {
        return NextResponse.json({ error: "Solo admin puede editar turnos." }, { status: 403 });
      }
      await env.DB.prepare(
        `UPDATE attendance_settings
         SET weekday_entry_time = ?, weekday_exit_time = ?,
             weekday_entry_tolerance_min = ?, weekday_exit_tolerance_min = ?,
             sunday_entry_time = ?, sunday_exit_time = ?,
             sunday_entry_tolerance_min = ?, sunday_exit_tolerance_min = ?,
             sunday_enabled = ?,
             updated_at = datetime('now')
         WHERE id = 1`
      )
        .bind(
          body.weekdayEntryTime,
          body.weekdayExitTime,
          Number(body.weekdayEntryToleranceMin),
          Number(body.weekdayExitToleranceMin),
          body.sundayEntryTime,
          body.sundayExitTime,
          Number(body.sundayEntryToleranceMin),
          Number(body.sundayExitToleranceMin),
          body.sundayEnabled ? 1 : 0
        )
        .run();
      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.ATTENDANCE_SETTINGS]);
      return NextResponse.json({ success: true });
    }

    if (action === "update_bonus_settings") {
      if (!isAdminRole(user.role)) {
        return NextResponse.json({ error: "Solo admin puede editar bonos." }, { status: 403 });
      }
      const stmts = (body.rules as Array<any>).map((r) =>
        env.DB.prepare(
          "UPDATE bonus_settings SET bonus_start_time = ?, is_active = ?, updated_at = datetime('now') WHERE day_of_week = ?"
        ).bind(r.bonusStartTime, r.isActive ? 1 : 0, Number(r.dayOfWeek))
      );
      await env.DB.batch(stmts);
      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.BONUS_SETTINGS]);
      return NextResponse.json({ success: true });
    }

    if (action === "upsert_subcategory") {
      if (!isAdminRole(user.role)) {
        return NextResponse.json({ error: "Solo admin gestiona categorías." }, { status: 403 });
      }
      const id = body.id || `sub-${crypto.randomUUID()}`;
      const name = String(body.name || "").trim();
      if (!name || !body.categoryId) {
        return NextResponse.json({ error: "Categoría y nombre son obligatorios." }, { status: 400 });
      }
      await env.DB.prepare(
        `INSERT INTO service_subcategories (id, category_id, name, sort_order, is_active)
         VALUES (?, ?, ?, ?, 1)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, sort_order = excluded.sort_order`
      )
        .bind(id, body.categoryId, name, Number(body.sortOrder ?? 10))
        .run();
      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SERVICES_HIERARCHY]);
      return NextResponse.json({ success: true, id });
    }

    if (action === "upsert_service") {
      if (!isAdminRole(user.role)) {
        return NextResponse.json({ error: "Solo admin gestiona servicios." }, { status: 403 });
      }
      const cat = await env.DB.prepare("SELECT * FROM service_categories WHERE id = ?")
        .bind(body.categoryId)
        .first<any>();
      if (!cat) return NextResponse.json({ error: "Categoría no válida." }, { status: 400 });

      if (cat.business_unit === "micropigmentacion" && !body.subcategoryId) {
        return NextResponse.json(
          { error: "En Micropigmentación la subcategoría (Cejas, Labios u Ojos) es obligatoria." },
          { status: 400 }
        );
      }

      const id = body.id || `srv-${crypto.randomUUID()}`;
      const isMicro = cat.business_unit === "micropigmentacion";
      const commType = body.commissionType === "fixed" ? "fixed" : "percent";
      const commVal = isMicro ? 0 : Math.max(0, Math.round(Number(body.commissionValue ?? 0)));

      if (body.id) {
        await env.DB.prepare(
          `UPDATE services
           SET business_unit = ?, category_id = ?, subcategory_id = ?, name = ?,
               price_cents = ?, duration_minutes = ?, commission_type = ?,
               commission_value = ?, sort_order = ?, is_active = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(
            cat.business_unit,
            cat.id,
            body.subcategoryId || null,
            String(body.name).trim(),
            Math.max(0, Math.round(Number(body.priceCents))),
            Math.max(5, Math.round(Number(body.durationMinutes || 30))),
            commType,
            commVal,
            Number(body.sortOrder ?? 0),
            body.isActive === false ? 0 : 1,
            id
          )
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO services (
            id, business_unit, category_id, subcategory_id, name,
            price_cents, duration_minutes, commission_type, commission_value, sort_order, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
          .bind(
            id,
            cat.business_unit,
            cat.id,
            body.subcategoryId || null,
            String(body.name).trim(),
            Math.max(0, Math.round(Number(body.priceCents))),
            Math.max(5, Math.round(Number(body.durationMinutes || 30))),
            commType,
            commVal,
            Number(body.sortOrder ?? 0)
          )
          .run();
      }

      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SERVICES_HIERARCHY]);
      return NextResponse.json({ success: true, id });
    }

    if (action === "upsert_specialist") {
      if (!isAdminRole(user.role)) {
        return NextResponse.json({ error: "Solo admin gestiona especialistas." }, { status: 403 });
      }
      const id = body.id || `esp-${crypto.randomUUID()}`;
      const qrCode =
        (body.qrCode && String(body.qrCode).trim()) ||
        `BELLPRO-QR-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

      const cleanPhone = body.phone ? String(body.phone).replace(/\D/g, "").slice(0, 9) || null : null;
      const cleanDni = body.dni ? String(body.dni).replace(/\D/g, "").slice(0, 8) || null : null;
      const cleanEmail = body.email ? String(body.email).trim().toLowerCase().slice(0, 120) || null : null;

      if (body.id) {
        await env.DB.prepare(
          `UPDATE specialists
           SET full_name = ?, specialty = ?, rotation_order = ?, phone = ?, dni = ?, email = ?, is_active = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(
            String(body.fullName).trim(),
            String(body.specialty || "General").trim(),
            Number(body.rotationOrder ?? 0),
            cleanPhone,
            cleanDni,
            cleanEmail,
            body.isActive === false || body.isActive === 0 ? 0 : 1,
            id
          )
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO specialists (id, full_name, specialty, rotation_order, qr_code, phone, dni, email, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
          .bind(
            id,
            String(body.fullName).trim(),
            String(body.specialty || "General").trim(),
            Number(body.rotationOrder ?? 0),
            qrCode,
            cleanPhone,
            cleanDni,
            cleanEmail
          )
          .run();
      }

      if (Array.isArray(body.categoryIds)) {
        const skillStmts: D1PreparedStatement[] = [
          env.DB.prepare("DELETE FROM specialist_skills WHERE specialist_id = ?").bind(id),
        ];
        for (const catId of body.categoryIds as string[]) {
          skillStmts.push(
            env.DB.prepare(
              "INSERT OR IGNORE INTO specialist_skills (id, specialist_id, category_id, service_id) VALUES (?, ?, ?, NULL)"
            ).bind(`sk-${crypto.randomUUID()}`, id, catId)
          );
        }
        await env.DB.batch(skillStmts);
      }

      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SPECIALISTS_CATALOG]);
      return NextResponse.json({ success: true, id, qrCode });
    }

    if (action === "toggle_specialist") {
      if (!isAdminRole(user.role)) {
        return NextResponse.json({ error: "Solo admin puede activar o desactivar especialistas." }, { status: 403 });
      }
      const specialistId = String(body.specialistId || "").trim();
      if (!specialistId) throw new AppError("ID de especialista requerido.", 400);
      const nextActive = body.isActive === false || body.isActive === 0 ? 0 : 1;

      await env.DB.prepare(
        `UPDATE specialists SET is_active = ?, updated_at = datetime('now') WHERE id = ?`
      )
        .bind(nextActive, specialistId)
        .run();

      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SPECIALISTS_CATALOG]);
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: nextActive === 1 ? "catalogs.activate_specialist" : "catalogs.deactivate_specialist",
        entityType: "specialists",
        entityId: specialistId,
        request,
      });
      return NextResponse.json({ success: true, is_active: nextActive });
    }

    if (action === "delete_specialist") {
      if (!isAdminRole(user.role)) {
        return NextResponse.json({ error: "Solo admin puede eliminar especialistas." }, { status: 403 });
      }
      const specialistId = String(body.specialistId || "").trim();
      if (!specialistId) throw new AppError("ID de especialista requerido.", 400);

      const sp = await env.DB.prepare("SELECT id, full_name FROM specialists WHERE id = ?")
        .bind(specialistId)
        .first<{ id: string; full_name: string }>();
      if (!sp) throw new AppError("Especialista no encontrada.", 404);

      const [cAppts, cAtt, cPerm, cPos, cInv] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS c FROM appointment_services WHERE specialist_id = ?")
          .bind(specialistId)
          .first<{ c: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS c FROM attendances WHERE specialist_id = ?")
          .bind(specialistId)
          .first<{ c: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS c FROM attendance_permissions WHERE specialist_id = ?")
          .bind(specialistId)
          .first<{ c: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS c FROM pos_sales WHERE specialist_id = ?")
          .bind(specialistId)
          .first<{ c: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS c FROM inventory_movements WHERE specialist_id = ?")
          .bind(specialistId)
          .first<{ c: number }>(),
      ]);

      const totalRefs =
        Number(cAppts?.c || 0) +
        Number(cAtt?.c || 0) +
        Number(cPerm?.c || 0) +
        Number(cPos?.c || 0) +
        Number(cInv?.c || 0);

      if (totalRefs > 0) {
        throw new AppError(
          `No se puede eliminar a ${sp.full_name} porque tiene ${totalRefs} registros históricos (citas, ventas o asistencias). Usa "Desactivar" para ocultar su perfil sin perder el historial contable.`,
          409
        );
      }

      await env.DB.prepare("DELETE FROM specialists WHERE id = ?").bind(specialistId).run();

      if (env.MEDIA) {
        await env.MEDIA.delete(`specialists/${specialistId}.webp`).catch(() => undefined);
      }
      if (env.BELL_PRO_KV) {
        try {
          const idx = (await env.BELL_PRO_KV.get(SPECIALIST_PHOTO_KV_KEY, "json")) as Record<
            string,
            number
          > | null;
          if (idx && specialistId in idx) {
            delete idx[specialistId];
            await env.BELL_PRO_KV.put(SPECIALIST_PHOTO_KV_KEY, JSON.stringify(idx));
          }
        } catch {
          // Ignorar
        }
      }

      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SPECIALISTS_CATALOG]);
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "catalogs.delete_specialist",
        entityType: "specialists",
        entityId: specialistId,
        details: { full_name: sp.full_name },
        request,
      });
      return NextResponse.json({ success: true });
    }

    if (action === "create_block") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo la Administradora puede registrar bloqueos de especialistas.", 403);
      }
      if (!body.specialistId || !body.startDate || !body.endDate || !body.reason) {
        throw new AppError("Especialista, rango de fechas y motivo son obligatorios.", 400);
      }
      const id = `blk-${crypto.randomUUID()}`;
      await env.DB.prepare(
        `INSERT INTO specialist_blocks (id, specialist_id, start_date, end_date, reason, is_active, created_by)
         VALUES (?, ?, ?, ?, ?, 1, ?)`
      )
        .bind(
          id,
          String(body.specialistId),
          String(body.startDate),
          String(body.endDate),
          String(body.reason).trim().slice(0, 300),
          user.id
        )
        .run();
      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SPECIALISTS_CATALOG]);
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "catalogs.create_block",
        entityType: "specialist_blocks",
        entityId: id,
        request,
      });
      return NextResponse.json({ success: true, id });
    }

    if (action === "deactivate_block") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo la Administradora puede desactivar bloqueos.", 403);
      }
      await env.DB.prepare("UPDATE specialist_blocks SET is_active = 0 WHERE id = ?")
        .bind(String(body.blockId || ""))
        .run();
      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SPECIALISTS_CATALOG]);
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: "catalogs.deactivate_block",
        entityType: "specialist_blocks",
        entityId: String(body.blockId || ""),
        request,
      });
      return NextResponse.json({ success: true });
    }

    if (action === "toggle_specialist") {
      if (!isAdminRole(user.role)) {
        throw new AppError("Solo la Administradora puede archivar o reactivar especialistas.", 403);
      }
      const specialistId = String(body.specialistId || "").trim();
      if (!specialistId) {
        throw new AppError("specialistId es obligatorio.", 400);
      }
      const nextActive = body.isActive ? 1 : 0;
      const spec = await env.DB.prepare("SELECT id, full_name FROM specialists WHERE id = ?")
        .bind(specialistId)
        .first<{ id: string; full_name: string }>();
      if (!spec) {
        throw new AppError("Especialista no encontrada.", 404);
      }
      await env.DB.prepare(
        "UPDATE specialists SET is_active = ?, updated_at = datetime('now') WHERE id = ?"
      )
        .bind(nextActive, specialistId)
        .run();
      await invalidateKVKeys(env.BELL_PRO_KV, [KV_KEYS.SPECIALISTS_CATALOG]);
      await recordAuditLog(env.DB, {
        userId: user.id,
        action: nextActive ? "catalogs.reactivate_specialist" : "catalogs.archive_specialist",
        entityType: "specialists",
        entityId: specialistId,
        details: { fullName: spec.full_name, isActive: nextActive },
        request,
      });
      return NextResponse.json({ success: true, id: specialistId, isActive: nextActive });
    }

    throw new AppError("Acción no soportada.", 400);
  } catch (err) {
    return handleApiError(err, "catalogs.post", request, "Error actualizando catálogos.");
  }
}
