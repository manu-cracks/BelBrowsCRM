import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AppEnv } from "@/lib/cloudflare";

/**
 * Adaptador D1 real en memoria sobre node:sqlite (Node 22+) para pruebas de integración.
 * Ejecuta las 10 migraciones reales de /migrations (incluyendo CHECKs, triggers y FTS5).
 */
class SqlitePreparedStatement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private params: unknown[] = [];

  constructor(db: DatabaseSync, sql: string) {
    this.db = db;
    this.sql = sql;
  }

  bind(...values: unknown[]) {
    this.params = values.map((v) => (v === undefined ? null : v));
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...(this.params as any[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{
    results: T[];
    success: boolean;
    meta: { changes: number; last_row_id: number };
  }> {
    const trimmed = this.sql.trim().toUpperCase();
    const isRead =
      trimmed.startsWith("SELECT") ||
      trimmed.startsWith("WITH") ||
      trimmed.startsWith("PRAGMA");
    const stmt = this.db.prepare(this.sql);
    if (isRead) {
      const results = stmt.all(...(this.params as any[])) as T[];
      return { results, success: true, meta: { changes: 0, last_row_id: 0 } };
    }
    const info = stmt.run(...(this.params as any[]));
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes ?? 0),
        last_row_id: Number(info.lastInsertRowid ?? 0),
      },
    };
  }

  async run(): Promise<{
    results: unknown[];
    success: boolean;
    meta: { changes: number; last_row_id: number };
  }> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...(this.params as any[]));
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes ?? 0),
        last_row_id: Number(info.lastInsertRowid ?? 0),
      },
    };
  }

  _executeSync(): {
    results: unknown[];
    success: boolean;
    meta: { changes: number; last_row_id: number };
  } {
    const trimmed = this.sql.trim().toUpperCase();
    const isRead =
      trimmed.startsWith("SELECT") ||
      trimmed.startsWith("WITH") ||
      trimmed.startsWith("PRAGMA");
    const stmt = this.db.prepare(this.sql);
    if (isRead) {
      const results = stmt.all(...(this.params as any[]));
      return { results, success: true, meta: { changes: 0, last_row_id: 0 } };
    }
    const info = stmt.run(...(this.params as any[]));
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes ?? 0),
        last_row_id: Number(info.lastInsertRowid ?? 0),
      },
    };
  }
}

function createMemoryKV(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string, type?: string) {
      const val = store.get(key);
      if (val === undefined) return null;
      if (type === "json") return JSON.parse(val);
      return val;
    },
    async put(key: string, value: string) {
      store.set(key, String(value));
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list() {
      return {
        keys: Array.from(store.keys()).map((name) => ({ name })),
        list_complete: true,
        cacheStatus: null,
      };
    },
  } as unknown as KVNamespace;
}

export function createTestAppEnv(): { env: AppEnv; db: DatabaseSync; close: () => void } {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");

  const migrationsDir = path.resolve(process.cwd(), "migrations");
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    db.exec(sql);
  }

  const d1 = {
    prepare(sql: string) {
      return new SqlitePreparedStatement(db, sql);
    },
    async batch(statements: SqlitePreparedStatement[]) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((s) => s._executeSync());
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    async exec(sql: string) {
      db.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  const env: AppEnv = {
    DB: d1,
    BELL_PRO_KV: createMemoryKV(),
    SESSION_SECRET: "test-session-secret-32-chars-minimum-1234",
    ENCRYPTION_KEY: "test-encryption-key-32-chars-minimum-12",
    META_APP_SECRET: "test-meta-app-secret-value",
  };

  return {
    env,
    db,
    close: () => db.close(),
  };
}
