import fs from 'node:fs';
import { loadConfig } from '../config.js';
import { createDb } from '../shared/db.js';
import { migrateDown, migrateUp } from '../shared/migrate.js';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

const direction = process.argv[2] ?? 'up';
const config = loadConfig();
const db = await createDb(config);
try {
  const ran = direction === 'down' ? await migrateDown(db, Number(process.argv[3] ?? 1)) : await migrateUp(db);
  console.log(ran.length ? `${direction}: ${ran.join(', ')}` : 'Nothing to migrate.');
} finally {
  await db.close();
}
