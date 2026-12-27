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
  // SUPABASE_DB_URL wins: on Vercel DATABASE_URL is owned by the Neon integration
  // and cannot be edited there.
  const url = process.env.SUPABASE_DB_URL?.trim() || process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({
      connectionString: withoutSslMode(url),
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      ssl: sslFor(url),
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
    // Migrations run on one connection inside one transaction. The lock is a
    // transaction lock, so it also works through Supabase's transaction pooler
    // (port 6543), where a session lock could land on another connection.
    const client = await pool.connect();
    try {
      await migrate(
        {
          query: async <T,>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as T[],
          exec: async (sql: string) => void (await client.query(sql)),
        },
        true,
      );
    } finally {
      client.release();
    }
    return db;
  } else {
    // PGlite keeps data in a local folder. On a serverless host that folder is
    // wiped on every deploy, so production must use a real Postgres.
    if (process.env.NODE_ENV === "production" && process.env.VERCEL) {
      throw new Error("SUPABASE_DB_URL or DATABASE_URL is required in production (Supabase / Neon Postgres).");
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

// All pending migrations apply together or not at all. With `lock`, several
// serverless instances starting at once wait for each other.
async function migrate(db: Db, lock = false) {
  await db.exec("BEGIN");
  try {
    if (lock) await db.query("SELECT pg_advisory_xact_lock(727001)");
    await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const done = new Set((await db.query<{ id: number }>("SELECT id FROM schema_migrations")).map((r) => Number(r.id)));
    for (const m of MIGRATIONS) {
      if (done.has(m.id)) continue;
      await db.exec(m.sql);
      await db.query("INSERT INTO schema_migrations (id) VALUES ($1)", [m.id]);
    }
    await db.exec("COMMIT");
  } catch (e) {
    await db.exec("ROLLBACK").catch(() => {});
    throw e;
  }
}

// TLS for the database connection. Local Postgres: none. Supabase signs its
// certificates with its own root CA: put that CA (Supabase > Database >
// Settings > SSL certificate) in DATABASE_CA_CERT to verify it fully;
// without it the connection is still encrypted but the server is not verified.
function sslFor(url: string) {
  if (/localhost|127\.0\.0\.1/.test(url)) return undefined;
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
  if (ca) return { ca, rejectUnauthorized: true };
  if (/supabase\.(co|com)/.test(url)) {
    console.warn("DATABASE_CA_CERT is not set: database traffic is encrypted but the certificate is not verified.");
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true };
}

// An sslmode in the URL would override the TLS settings above.
function withoutSslMode(url: string): string {
  if (!/[?&]sslmode=/.test(url)) return url;
  try {
    const u = new URL(url);
    u.searchParams.delete("sslmode");
    return u.toString();
  } catch {
    return url;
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
