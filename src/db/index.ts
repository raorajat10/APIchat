import { MIGRATIONS } from "./migrations";

// Minimal query interface so the same code runs on Postgres (production)
// and PGlite (local development and tests, no server needed).
export type Row = Record<string, unknown>;
export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
}

type G = typeof globalThis & { __sarvatraDb?: Promise<Db> };

async function create(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: true },
    });
    // A dropped idle connection must not crash the process.
    pool.on("error", (e) => console.error("pg pool error", e.message));
    db = {
      async query<T>(sql: string, params: unknown[] = []) {
        const r = await pool.query(sql, params);
        return r.rows as T[];
      },
      async exec(sql: string) {
        await pool.query(sql);
      },
    };
    // Several serverless instances can start at once: only one may migrate.
    const client = await pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock(727001)");
      await migrate({
        query: async <T,>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as T[],
        exec: async (sql: string) => void (await client.query(sql)),
      });
    } finally {
      await client.query("SELECT pg_advisory_unlock(727001)").catch(() => {});
      client.release();
    }
    return db;
  } else {
    // PGlite keeps data in a local folder. On a serverless host that folder is
    // wiped on every deploy, so production must use a real Postgres.
    if (process.env.NODE_ENV === "production" && process.env.VERCEL) {
      throw new Error("DATABASE_URL is required in production (Neon / Supabase Postgres).");
    }
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = process.env.PGLITE_DIR;
    const lite = dir ? new PGlite(dir) : new PGlite();
    db = {
      async query<T>(sql: string, params: unknown[] = []) {
        const r = await lite.query(sql, params);
        return r.rows as T[];
      },
      async exec(sql: string) {
        await lite.exec(sql);
      },
    };
  }
  await migrate(db);
  return db;
}

async function migrate(db: Db) {
  await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  const done = new Set((await db.query<{ id: number }>("SELECT id FROM schema_migrations")).map((r) => Number(r.id)));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.exec("BEGIN;" + m.sql + `;INSERT INTO schema_migrations (id) VALUES (${m.id});COMMIT;`);
  }
}

export function getDb(): Promise<Db> {
  const g = globalThis as G;
  if (!g.__sarvatraDb) {
    // If the database is briefly unreachable, try again on the next request
    // instead of remembering the failure until the server restarts.
    g.__sarvatraDb = create().catch((e) => {
      g.__sarvatraDb = undefined;
      throw e;
    });
  }
  return g.__sarvatraDb;
}

export async function q<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await getDb()).query<T>(sql, params);
}

export async function one<T = Row>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(sql, params);
  return rows[0] ?? null;
}
