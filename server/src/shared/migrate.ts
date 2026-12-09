import type { Db } from './db.js';
import { migrations as allMigrations, type Migration } from '../migrations/index.js';

async function ensureTable(db: Db) {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
}

async function applied(db: Db): Promise<string[]> {
  const rows = await db.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id');
  return rows.map((r) => r.id);
}

export async function migrateUp(db: Db, migrations: Migration[] = allMigrations): Promise<string[]> {
  await ensureTable(db);
  const done = new Set(await applied(db));
  const ran: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.up);
      await tx.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
    });
    ran.push(m.id);
  }
  return ran;
}

export async function migrateDown(db: Db, steps = 1, migrations: Migration[] = allMigrations): Promise<string[]> {
  await ensureTable(db);
  const done = (await applied(db)).reverse().slice(0, steps);
  const ran: string[] = [];
  for (const id of done) {
    const m = migrations.find((x) => x.id === id);
    if (!m) throw new Error(`Unknown migration ${id}`);
    await db.transaction(async (tx) => {
      await tx.exec(m.down);
      await tx.query('DELETE FROM schema_migrations WHERE id = $1', [m.id]);
    });
    ran.push(m.id);
  }
  return ran;
}
