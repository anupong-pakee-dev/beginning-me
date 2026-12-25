import pg from 'pg';
import type { PGlite } from '@electric-sql/pglite';

/**
 * Minimal database interface shared by all modules.
 * Two drivers: real PostgreSQL (pg) for production, PGlite (embedded Postgres)
 * for local development and tests — same SQL for both.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs several statements without parameters (used by migrations). */
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Return int8 / numeric as JS numbers (amounts are satang and fit safely) and
// dates as plain 'YYYY-MM-DD' strings so no time-zone shifting can happen.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));
pg.types.setTypeParser(1082, (v) => v);

export function createPgDb(connectionString: string, onPool?: (pool: pg.Pool) => void): Db {
  const pool = new pg.Pool({ connectionString });
  onPool?.(pool);
  // Hosted databases drop connections when they go to sleep. Without a listener that
  // would end the process; the pool opens a new connection for the next query.
  const lost = (err: Error) => console.warn(`PostgreSQL connection lost: ${err.message}`);
  pool.on('error', lost);
  const wrap = (q: pg.Pool | pg.PoolClient): Omit<Db, 'transaction' | 'close'> => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await q.query(sql, params);
      return res.rows as T[];
    },
    async exec(sql: string) {
      await q.query(sql);
    },
  });
  const db: Db = {
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      client.on('error', lost); // the pool only listens while the connection is idle
      try {
        await client.query('BEGIN');
        const tx: Db = {
          ...wrap(client),
          transaction: (inner) => inner(tx),
          close: async () => {},
        };
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {}); // fails when the connection is gone; keep the first error
        throw err;
      } finally {
        client.off('error', lost);
        client.release();
      }
    },
    close: () => pool.end(),
  };
  return db;
}

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite'); // not needed, or shipped, in production
  const lite = await PGlite.create(dataDir);
  type Q = Pick<PGlite, 'query' | 'exec'>;
  const wrap = (q: Q): Omit<Db, 'transaction' | 'close'> => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await q.query<T>(sql, params);
      return res.rows.map(normalizeRow) as T[];
    },
    async exec(sql: string) {
      await q.exec(sql);
    },
  });
  const db: Db = {
    ...wrap(lite),
    transaction(fn) {
      return lite.transaction(async (t) => {
        const tx: Db = { ...wrap(t), transaction: (inner) => inner(tx), close: async () => {} };
        return fn(tx);
      });
    },
    close: () => lite.close(),
  };
  return db;
}

function normalizeRow<T>(row: T): T {
  for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
    if (typeof v === 'bigint') (row as Record<string, unknown>)[k] = Number(v);
  }
  return row;
}

export async function createDb(opts: {
  databaseUrl?: string;
  pgliteDir?: string;
  onPool?: (pool: pg.Pool) => void;
}): Promise<Db> {
  if (opts.databaseUrl) return createPgDb(opts.databaseUrl, opts.onPool);
  if (process.env.VERCEL) throw new Error('DATABASE_URL is required on Vercel: there is no disk for the embedded database');
  return createPgliteDb(opts.pgliteDir);
}
