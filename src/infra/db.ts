import pg from "pg";
import { env } from "../config/env";
import { log } from "../core/log";

// Return dates as ISO strings and 64-bit ints / numerics as numbers (all values here fit in 2^53 santim).
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

export type Query = <T = Record<string, any>>(text: string, params?: unknown[]) => Promise<T[]>;

let pool: pg.Pool | undefined;

function connection(url: string): pg.PoolConfig {
  const u = new URL(url);
  const mode = u.searchParams.get("sslmode");
  u.searchParams.delete("sslmode");
  const local = ["localhost", "127.0.0.1", "db"].includes(u.hostname);
  return { connectionString: u.toString(), ssl: mode === "disable" || local ? false : { rejectUnauthorized: true } };
}

function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({ ...connection(env().DATABASE_URL), max: env().DB_POOL_MAX, idleTimeoutMillis: 10_000 });
    // A dropped idle connection (Neon closes them) emits 'error'; unhandled, it would crash a long-running process.
    pool.on("error", (e) => log.warn("db_idle_client_error", { error: e.message }));
  }
  return pool;
}

export const q: Query = async (text, params = []) => (await getPool().query(text, params)).rows as any[];

/** Runs `fn` on one connection inside a transaction; rolls back if it throws. */
export async function tx<T>(fn: (query: Query) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const out = await fn(async (text, params = []) => (await client.query(text, params)).rows as any[]);
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function closeDb() {
  await pool?.end();
  pool = undefined;
}
