import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import * as schema from "./schema";
import { seedInitialData } from "./seed";
import { log } from "@/lib/logger";

export type AppDatabase = NodePgDatabase<typeof schema>;
export type DbDriver = "postgres" | "pglite";

interface DbState {
  db: AppDatabase;
  driver: DbDriver;
  pool?: Pool;
  pglite?: PGlite;
  initialized: boolean;
  initPromise: Promise<void> | null;
  pgliteTxQueue: Promise<unknown>;
}

const globalForDb = globalThis as unknown as {
  __seansflowDbState?: DbState;
};

function isPostgresUrl(url: string | undefined): boolean {
  return Boolean(
    url && (url.startsWith("postgres://") || url.startsWith("postgresql://"))
  );
}

function createDbState(): DbState {
  const url =
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim();

  if (url && isPostgresUrl(url)) {
    const needsSsl =
      url.includes("sslmode=require") ||
      url.includes("neon.tech") ||
      url.includes("supabase.co");
    const pool = new Pool({
      connectionString: url,
      max: 10,
      ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
    const db = drizzlePg(pool, { schema });
    return {
      db,
      driver: "postgres",
      pool,
      initialized: false,
      initPromise: null,
      pgliteTxQueue: Promise.resolve(),
    };
  }

  const pgliteTarget =
    url && url.startsWith("pglite://")
      ? url.replace("pglite://", "") || undefined
      : undefined;
  const pglite = pgliteTarget ? new PGlite(pgliteTarget) : new PGlite();
  const db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;

  return {
    db,
    driver: "pglite",
    pglite,
    initialized: false,
    initPromise: null,
    pgliteTxQueue: Promise.resolve(),
  };
}

function getState(): DbState {
  if (!globalForDb.__seansflowDbState) {
    globalForDb.__seansflowDbState = createDbState();
  }
  return globalForDb.__seansflowDbState;
}

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL,
    specialty TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS therapist_schedules (
    id TEXT PRIMARY KEY,
    therapist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL,
    start_minute INTEGER NOT NULL,
    end_minute INTEGER NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
  );`,
  `CREATE TABLE IF NOT EXISTS appointments (
    id TEXT PRIMARY KEY,
    therapist_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    start_time TIMESTAMPTZ NOT NULL,
    end_time TIMESTAMPTZ NOT NULL,
    session_type TEXT NOT NULL DEFAULT 'online',
    status TEXT NOT NULL DEFAULT 'scheduled',
    cancel_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_active_slot
    ON appointments (therapist_id, start_time)
    WHERE status = 'scheduled';`,
  `CREATE TABLE IF NOT EXISTS session_notes (
    id TEXT PRIMARY KEY,
    appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    summary TEXT NOT NULL,
    follow_up_plan TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
];

export async function ensureDatabaseReady(): Promise<AppDatabase> {
  const state = getState();
  if (state.initialized) {
    return state.db;
  }

  if (!state.initPromise) {
    state.initPromise = (async () => {
      for (const stmt of DDL_STATEMENTS) {
        await state.db.execute(sql.raw(stmt));
      }
      await seedInitialData(state.db);
      state.initialized = true;
      log("info", { event: "db_initialized", driver: state.driver });
    })().catch((err) => {
      state.initPromise = null;
      throw err;
    });
  }

  await state.initPromise;
  return state.db;
}

export function getDbDriver(): DbDriver {
  return getState().driver;
}

/**
 * Runs a transactional operation safely on both real PostgreSQL Pool (parallel pooled connections
 * using pg_advisory_xact_lock) and single-connection PGlite (serialized via promise queue).
 */
export async function runInTransaction<T>(
  fn: (tx: AppDatabase) => Promise<T>
): Promise<T> {
  const db = await ensureDatabaseReady();
  const state = getState();

  if (state.driver === "postgres") {
    return db.transaction(async (tx) => fn(tx as unknown as AppDatabase));
  }

  const next = state.pgliteTxQueue.then(() =>
    db.transaction(async (tx) => fn(tx as unknown as AppDatabase))
  );
  state.pgliteTxQueue = next.catch(() => undefined);
  return next;
}

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  driver: DbDriver;
  latencyMs: number;
  error?: string;
}> {
  const start = Date.now();
  try {
    const db = await ensureDatabaseReady();
    await db.execute(sql`SELECT 1 AS ok`);
    return {
      ok: true,
      driver: getState().driver,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      driver: getState().driver,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : "Unknown database error",
    };
  }
}

export async function resetDatabaseForTests(): Promise<void> {
  const db = await ensureDatabaseReady();
  await db.execute(
    sql.raw(
      "TRUNCATE TABLE audit_logs, session_notes, appointments, therapist_schedules, users RESTART IDENTITY CASCADE;"
    )
  );
  await seedInitialData(db);
}

export async function closeDatabase(): Promise<void> {
  const state = globalForDb.__seansflowDbState;
  if (!state) return;
  if (state.pool) {
    await state.pool.end();
  }
  if (state.pglite) {
    await state.pglite.close();
  }
  globalForDb.__seansflowDbState = undefined;
}
