import type { AppEnv } from "./cloudflare";
import type {
  AttendanceSettings,
  BonusSetting,
  SalonConfig,
  ServiceCategory,
  ServiceRecord,
  ServiceSubcategory,
  SpecialistBlock,
  SpecialistRecord,
  SpecialistSkill,
} from "./types";

export const KV_KEYS = {
  SALON_CONFIG: "cfg:salon_config:v1",
  ATTENDANCE_SETTINGS: "cfg:attendance_settings:v1",
  BONUS_SETTINGS: "cfg:bonus_settings:v1",
  SERVICES_HIERARCHY: "cat:services_hierarchy:v1",
  SPECIALISTS_CATALOG: "cat:specialists_catalog:v1",
  DASHBOARD_VERSION: "ver:dashboard:v1",
} as const;

const CACHE_TTL_SECONDS = 60 * 60 * 6; // 6 horas con invalidación explícita al editar
const DASHBOARD_CACHE_TTL_SECONDS = 60; // 60s con invalidación O(1) por versión al mutar datos

async function readThroughKV<T>(
  kv: KVNamespace | undefined,
  key: string,
  loader: () => Promise<T>
): Promise<T> {
  if (kv) {
    try {
      const cached = await kv.get(key, "json");
      if (cached !== null) {
        return cached as T;
      }
    } catch {
      // Fallback silencioso a D1 ante error transitorio de KV
    }
  }

  const fresh = await loader();
  if (kv) {
    try {
      await kv.put(key, JSON.stringify(fresh), { expirationTtl: CACHE_TTL_SECONDS });
    } catch {
      // Ignorar fallo de escritura en caché
    }
  }
  return fresh;
}

export async function invalidateKVKeys(kv: KVNamespace | undefined, keys: string[]): Promise<void> {
  if (!kv || keys.length === 0) return;
  await Promise.all(
    keys.map(async (k) => {
      try {
        await kv.delete(k);
      } catch {
        // Ignorar fallo de limpieza
      }
    })
  );
}

/** Invalida en O(1) todas las vistas cacheadas del Dashboard incrementando su versión. */
export async function invalidateDashboardCache(kv: KVNamespace | undefined): Promise<void> {
  if (!kv) return;
  try {
    await kv.put(KV_KEYS.DASHBOARD_VERSION, crypto.randomUUID(), {
      expirationTtl: CACHE_TTL_SECONDS,
    });
  } catch {
    // Fallback silencioso
  }
}

export async function readThroughDashboardKV<T>(
  kv: KVNamespace | undefined,
  cacheKeySuffix: string,
  loader: () => Promise<T>
): Promise<T> {
  if (!kv) return loader();
  let version = "v0";
  try {
    version = (await kv.get(KV_KEYS.DASHBOARD_VERSION)) || "v0";
    const key = `dash:${version}:${cacheKeySuffix}`;
    const cached = await kv.get(key, "json");
    if (cached !== null) return cached as T;
    const fresh = await loader();
    await kv.put(key, JSON.stringify(fresh), { expirationTtl: DASHBOARD_CACHE_TTL_SECONDS }).catch(() => {});
    return fresh;
  } catch {
    return loader();
  }
}

export async function getCachedSalonConfig(env: AppEnv): Promise<SalonConfig> {
  return readThroughKV(env.BELL_PRO_KV, KV_KEYS.SALON_CONFIG, async () => {
    const row = await env.DB.prepare("SELECT * FROM salon_config WHERE id = 1").first<SalonConfig>();
    return (
      row ?? {
        id: 1,
        business_name: "Bell Pro System",
        reference_advance_cents: 1000,
        card_surcharge_pct: 3.0,
        updated_at: new Date().toISOString(),
      }
    );
  });
}

export async function getCachedAttendanceSettings(env: AppEnv): Promise<AttendanceSettings> {
  return readThroughKV(env.BELL_PRO_KV, KV_KEYS.ATTENDANCE_SETTINGS, async () => {
    const row = await env.DB.prepare(
      "SELECT * FROM attendance_settings WHERE id = 1"
    ).first<AttendanceSettings>();
    return (
      row ?? {
        id: 1,
        weekday_entry_time: "09:00",
        weekday_exit_time: "21:00",
        weekday_entry_tolerance_min: 5,
        weekday_exit_tolerance_min: 10,
        sunday_entry_time: "10:00",
        sunday_exit_time: "20:00",
        sunday_entry_tolerance_min: 5,
        sunday_exit_tolerance_min: 10,
        sunday_enabled: 0,
        updated_at: new Date().toISOString(),
      }
    );
  });
}

export async function getCachedBonusSettings(env: AppEnv): Promise<BonusSetting[]> {
  return readThroughKV(env.BELL_PRO_KV, KV_KEYS.BONUS_SETTINGS, async () => {
    const res = await env.DB.prepare(
      "SELECT * FROM bonus_settings ORDER BY day_of_week ASC"
    ).all<BonusSetting>();
    return res.results ?? [];
  });
}

export interface ServicesHierarchyCache {
  categories: ServiceCategory[];
  subcategories: ServiceSubcategory[];
  services: ServiceRecord[];
}

export async function getCachedServicesHierarchy(env: AppEnv): Promise<ServicesHierarchyCache> {
  return readThroughKV(env.BELL_PRO_KV, KV_KEYS.SERVICES_HIERARCHY, async () => {
    const [cats, subs, srvs] = await env.DB.batch([
      env.DB.prepare(
        "SELECT * FROM service_categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC"
      ),
      env.DB.prepare(
        "SELECT * FROM service_subcategories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC"
      ),
      env.DB.prepare(
        `SELECT s.*, c.name AS category_name, sc.name AS subcategory_name
         FROM services s
         JOIN service_categories c ON c.id = s.category_id
         LEFT JOIN service_subcategories sc ON sc.id = s.subcategory_id
         WHERE s.is_active = 1
         ORDER BY s.business_unit ASC, c.sort_order ASC, s.sort_order ASC, s.name ASC`
      ),
    ]);
    return {
      categories: (cats.results ?? []) as unknown as ServiceCategory[],
      subcategories: (subs.results ?? []) as unknown as ServiceSubcategory[],
      services: (srvs.results ?? []) as unknown as ServiceRecord[],
    };
  });
}

export interface SpecialistsCatalogCache {
  specialists: SpecialistRecord[];
  skills: SpecialistSkill[];
  blocks: SpecialistBlock[];
}

export async function getCachedSpecialistsCatalog(env: AppEnv): Promise<SpecialistsCatalogCache> {
  return readThroughKV(env.BELL_PRO_KV, KV_KEYS.SPECIALISTS_CATALOG, async () => {
    const [specs, skills, blocks] = await env.DB.batch([
      env.DB.prepare(
        "SELECT * FROM specialists WHERE is_active = 1 ORDER BY rotation_order ASC, full_name ASC"
      ),
      env.DB.prepare("SELECT * FROM specialist_skills"),
      env.DB.prepare(
        `SELECT b.*, sp.full_name AS specialist_name
         FROM specialist_blocks b
         JOIN specialists sp ON sp.id = b.specialist_id
         WHERE b.is_active = 1
         ORDER BY b.start_date DESC`
      ),
    ]);
    return {
      specialists: (specs.results ?? []) as unknown as SpecialistRecord[],
      skills: (skills.results ?? []) as unknown as SpecialistSkill[],
      blocks: (blocks.results ?? []) as unknown as SpecialistBlock[],
    };
  });
}
