import pg from 'pg';
import { newDb } from 'pg-mem';
import { config } from '../config.js';

const { Pool } = pg;

let pool = null;
let usingPgMem = false;

/**
 * Initializes and returns the database pool.
 * Uses real PostgreSQL when DATABASE_URL is configured (and not in test/pg-mem mode),
 * otherwise falls back to pg-mem for zero-config local runs and automated tests.
 */
export async function getPool() {
  if (pool) return pool;

  if (!config.usePgMem && config.databaseUrl) {
    const pgPool = new Pool({
      connectionString: config.databaseUrl,
      ssl: config.databaseUrl.includes('localhost') || config.databaseUrl.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
    });
    try {
      await pgPool.query('SELECT 1');
      pool = pgPool;
      usingPgMem = false;
      return pool;
    } catch (err) {
      console.warn('[DB] Could not connect to DATABASE_URL, falling back to pg-mem:', err.message);
      await pgPool.end().catch(() => {});
    }
  }

  const mem = newDb({ autoCreateForeignKeyIndices: true });
  mem.public.registerFunction({
    name: 'now',
    returns: mem.public.getType('timestamptz'),
    implementation: () => new Date(),
  });
  const adapter = mem.adapters.createPg();
  pool = new adapter.Pool();
  usingPgMem = true;
  return pool;
}

export async function query(text, params = []) {
  const p = await getPool();
  return p.query(text, params);
}

export async function withTransaction(fn) {
  const p = await getPool();
  const client = await p.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export function isPgMem() {
  return usingPgMem;
}

export async function resetPoolForTests() {
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
  }
}
