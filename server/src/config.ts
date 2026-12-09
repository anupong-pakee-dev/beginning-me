import path from 'node:path';

export type AppEnv = 'development' | 'production' | 'test';

export interface Config {
  env: AppEnv;
  port: number;
  host: string;
  /** Public URL of the web app, used to build links in emails. */
  appUrl: string;
  /** postgres://... — when set, a real PostgreSQL server is used. */
  databaseUrl?: string;
  /** Folder for the embedded PGlite database (used when databaseUrl is empty). Undefined = in-memory. */
  pgliteDir?: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  sessionTtlDays: number;
  email: {
    provider: 'console' | 'resend' | 'memory';
    from: string;
    resendApiKey?: string;
  };
  rateLimitEnabled: boolean;
  featureFlags: Record<string, boolean>;
  /** Built frontend (web/dist). Served by the API server when present. */
  webDistDir?: string;
}

function bool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

/** FEATURE_FLAGS="csvExport=on,darkMode=off" */
export function parseFeatureFlags(raw: string | undefined): Record<string, boolean> {
  const flags: Record<string, boolean> = {};
  for (const part of (raw ?? '').split(',')) {
    const [name, value] = part.split('=').map((s) => s.trim());
    if (name) flags[name] = bool(value, true);
  }
  return flags;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const appEnv = (env.NODE_ENV as AppEnv) || 'development';
  const isProd = appEnv === 'production';
  const provider = (env.EMAIL_PROVIDER as Config['email']['provider']) || 'console';
  return {
    env: appEnv,
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? (isProd ? '0.0.0.0' : '127.0.0.1'),
    appUrl: (env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
    databaseUrl: env.DATABASE_URL || undefined,
    pgliteDir: env.PGLITE_DIR ?? path.resolve('data', 'pglite'),
    cookieSecure: bool(env.COOKIE_SECURE, isProd),
    trustProxy: bool(env.TRUST_PROXY, false),
    sessionTtlDays: Number(env.SESSION_TTL_DAYS ?? 30),
    email: {
      provider,
      from: env.EMAIL_FROM ?? 'Budget <no-reply@example.com>',
      resendApiKey: env.RESEND_API_KEY,
    },
    rateLimitEnabled: bool(env.RATE_LIMIT_ENABLED, true),
    featureFlags: parseFeatureFlags(env.FEATURE_FLAGS),
    webDistDir: env.WEB_DIST_DIR ?? path.resolve('..', 'web', 'dist'),
  };
}
