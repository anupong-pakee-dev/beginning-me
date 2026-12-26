import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createPgliteDb, type Db } from '../src/shared/db.js';
import { MemoryEmailProvider } from '../src/shared/email/index.js';
import { migrateUp } from '../src/shared/migrate.js';
import type { SsoClient } from '../src/modules/auth/sso.js';

export class TestClock {
  constructor(public current = new Date('2026-12-09T05:00:00Z')) {}
  now = () => new Date(this.current);
  set(iso: string) {
    this.current = new Date(iso);
  }
  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export interface TestCtx {
  app: FastifyInstance;
  db: Db;
  mail: MemoryEmailProvider;
  clock: TestClock;
  close(): Promise<void>;
}

export async function setup(opts: { rateLimit?: boolean; sso?: SsoClient; demo?: boolean } = {}): Promise<TestCtx> {
  const db = await createPgliteDb();
  await migrateUp(db);
  const mail = new MemoryEmailProvider();
  const clock = new TestClock();
  const config = {
    ...loadConfig({
      NODE_ENV: 'test',
      APP_URL: 'http://app.test',
      ...(opts.demo ? { DEMO_MODE: 'true' } : {}),
      ...(opts.sso ? { SSO_ISSUER: 'https://notes.test', SSO_CLIENT_ID: 'budget', SSO_CLIENT_SECRET: 's'.repeat(40) } : {}),
    }),
    rateLimitEnabled: opts.rateLimit ?? false,
    webDistDir: undefined,
  };
  const app = await buildApp({ config, db, emailProvider: mail, clock, ssoClient: opts.sso });
  return {
    app,
    db,
    mail,
    clock,
    async close() {
      await app.close();
      await db.close();
    },
  };
}

/** A browser-like client: keeps cookies and sends the CSRF header. */
export class Agent {
  jar: Record<string, string> = { csrf_token: 'test-csrf-token' };
  constructor(
    private app: FastifyInstance,
    public lang = 'th',
  ) {}

  async req(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, body?: unknown, opts: { csrf?: boolean } = {}) {
    const headers: Record<string, string> = { 'accept-language': this.lang };
    if (opts.csrf !== false) headers['x-csrf-token'] = this.jar.csrf_token;
    const res = await this.app.inject({ method, url: `/api/v1${url}`, payload: body as object, cookies: this.jar, headers });
    for (const c of res.cookies as { name: string; value: string; expires?: Date; maxAge?: number }[]) {
      const expired = c.value === '' || c.maxAge === 0 || (c.expires && c.expires.getTime() < Date.now());
      if (expired) delete this.jar[c.name];
      else this.jar[c.name] = c.value;
    }
    return { status: res.statusCode, body: res.json() as any };
  }
  get = (url: string) => this.req('GET', url);
  post = (url: string, body?: unknown) => this.req('POST', url, body ?? {});
  patch = (url: string, body?: unknown) => this.req('PATCH', url, body ?? {});
  del = (url: string) => this.req('DELETE', url);
}

export function tokenFrom(text: string): string {
  const m = text.match(/token=([A-Za-z0-9_\-%]+)/);
  if (!m) throw new Error('no token in email');
  return decodeURIComponent(m[1]);
}

export async function registered(app: FastifyInstance, email = 'a@example.com', password = 'password123', lang = 'th') {
  const agent = new Agent(app, lang);
  const res = await agent.post('/auth/register', { email, password });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return agent;
}
