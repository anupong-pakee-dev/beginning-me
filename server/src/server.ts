import fs from 'node:fs';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './shared/db.js';
import { migrateUp } from './shared/migrate.js';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

const config = loadConfig();
if (!config.databaseUrl && config.pgliteDir) fs.mkdirSync(config.pgliteDir, { recursive: true });
const db = await createDb(config);

if (process.env.AUTO_MIGRATE !== 'false') {
  const ran = await migrateUp(db);
  if (ran.length) console.log(`Applied migrations: ${ran.join(', ')}`);
}

const app = await buildApp({
  config,
  db,
  logger: config.env === 'production' ? true : { level: 'info', transport: undefined },
});

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.port, host: config.host });
console.log(`API ready on http://${config.host}:${config.port} (db: ${config.databaseUrl ? 'postgres' : 'pglite'})`);
