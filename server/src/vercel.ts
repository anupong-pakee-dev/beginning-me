import type { IncomingMessage, ServerResponse } from 'node:http';
import { attachDatabasePool } from '@vercel/functions';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './shared/db.js';

/**
 * The API as a Vercel Function. Differences from server.ts: Vercel serves the web app
 * itself, migrations run once per deploy (vercel.json) and there is no port to listen on.
 */
async function start() {
  // Vercel sets the forwarded address itself, so it can be trusted.
  const config = { ...loadConfig(), trustProxy: true, webDistDir: undefined };
  const db = await createDb({ ...config, onPool: attachDatabasePool });
  const app = await buildApp({ config, db, logger: true });
  await app.ready();
  return app;
}

let app: ReturnType<typeof start> | undefined;

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  app ??= start().catch((err) => {
    app = undefined; // try again on the next request
    throw err;
  });
  (await app).server.emit('request', req, res);
}
