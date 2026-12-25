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
  /** Adds a trial next to normal sign-up: anyone can open a throwaway account with sample data. Not available together with `sso`. */
  demoMode: boolean;
  /** Sign in with a note_me account (single sign-on). Null = this app's own email + password sign-in. */
  sso: SsoConfig | null;
}

export interface SsoConfig {
  /** note_me's public address, where the browser is sent to sign in (e.g. https://notes.example.com). */
  issuer: string;
  /** Address this server uses to reach note_me's API; defaults to `issuer`. */
  internalUrl: string;
  clientId: string;
  clientSecret: string;
  /** Must be listed in note_me's SSO_REDIRECT_URIS exactly. */
  redirectUri: string;
  /** How often (seconds) a signed-in session is re-checked with note_me. */
  checkIntervalSec: number;
}

function loadSso(env: NodeJS.ProcessEnv, appUrl: string): SsoConfig | null {
  const issuer = env.SSO_ISSUER?.trim().replace(/\/+$/, '');
  if (!issuer) return null;
  new URL(issuer); // throws on a malformed address
  const clientId = env.SSO_CLIENT_ID?.trim() || 'budget';
  const clientSecret = env.SSO_CLIENT_SECRET ?? '';
  if (clientSecret.length < 32) throw new Error('SSO_CLIENT_SECRET must be at least 32 characters when SSO_ISSUER is set');
  return {
    issuer,
    internalUrl: (env.SSO_INTERNAL_URL?.trim() || issuer).replace(/\/+$/, ''),
    clientId,
    clientSecret,
    redirectUri: `${appUrl}/api/v1/auth/sso/callback`,
    checkIntervalSec: Number(env.SSO_CHECK_SECONDS ?? 300),
  };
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
  const vercelUrl = env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const appUrl = (env.APP_URL || env.RENDER_EXTERNAL_URL || vercelUrl || 'http://localhost:5173').replace(/\/$/, '');
  return {
    env: appEnv,
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? (isProd ? '0.0.0.0' : '127.0.0.1'),
    appUrl,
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
    demoMode: bool(env.DEMO_MODE, false),
    sso: loadSso(env, appUrl),
  };
}
