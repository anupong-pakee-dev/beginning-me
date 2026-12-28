import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import type { Config } from './config.js';
import type { Db } from './shared/db.js';
import { ConsoleEmailProvider, EmailService, ResendEmailProvider, type EmailProvider } from './shared/email/index.js';
import { AppError, isAppError } from './shared/errors.js';
import { EventBus } from './shared/events.js';
import { FeatureFlags } from './shared/featureFlags.js';
import { CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE, type CookieOptions } from './shared/http.js';
import { localeFromHeader, t, type Locale } from './shared/i18n.js';
import { RateLimiter } from './shared/rateLimit.js';
import { systemClock, type Clock } from './shared/time.js';
import { AuthRepo } from './modules/auth/repo.js';
import { AuthService } from './modules/auth/service.js';
import { authRoutes } from './modules/auth/routes.js';
import { demoSeeder } from './modules/auth/demo.js';
import { HttpSsoClient, type NewNote, type SsoClient } from './modules/auth/sso.js';
import { accountRoutes } from './modules/account/routes.js';
import { LedgerRepo } from './modules/ledger/repo.js';
import { LedgerService } from './modules/ledger/service.js';
import { ledgerRoutes } from './modules/ledger/routes.js';
import { ReportsService } from './modules/reports/service.js';
import { reportsRoutes } from './modules/reports/routes.js';
import { SavingsRepo } from './modules/savings/repo.js';
import { SavingsService } from './modules/savings/service.js';
import { savingsRoutes } from './modules/savings/routes.js';
import { PARTNER_PREFIX, partnerRoutes } from './modules/partner/routes.js';

export interface AppDeps {
  config: Config;
  db: Db;
  emailProvider?: EmailProvider;
  clock?: Clock;
  logger?: FastifyServerOptions['logger'];
  /** Talks to note_me when config.sso is set; tests pass a fake. */
  ssoClient?: SsoClient;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function errorBody(err: AppError, locale: Locale) {
  const fields: Record<string, { code: string; message: string }> = {};
  for (const [name, f] of Object.entries(err.fields)) {
    fields[name] = { code: f.code, message: t(locale, `fields.${f.code}`, f.params) };
  }
  return { error: { code: err.code, message: t(locale, `errors.${err.code}`), fields } };
}

function defaultEmailProvider(config: Config, log: (m: string) => void): EmailProvider {
  if (config.email.provider === 'resend') {
    if (!config.email.resendApiKey) throw new Error('RESEND_API_KEY is required when EMAIL_PROVIDER=resend');
    return new ResendEmailProvider(config.email.resendApiKey, config.email.from);
  }
  // Plain console output (not the JSON logger) so links in dev emails stay clickable.
  return config.env === 'production' ? new ConsoleEmailProvider(log) : new ConsoleEmailProvider();
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, db } = deps;
  const clock = deps.clock ?? systemClock;
  const app = Fastify({
    logger: deps.logger ?? false,
    trustProxy: config.trustProxy,
    bodyLimit: 64 * 1024,
  });

  // ── shared services ───────────────────────────────────
  const events = new EventBus((err, event) => app.log.error({ err, event }, 'event handler failed'));
  const email = new EmailService(deps.emailProvider ?? defaultEmailProvider(config, (m) => app.log.info(m)), config.appUrl);
  const limiter = new RateLimiter(db, config.rateLimitEnabled);
  const flags = new FeatureFlags(config.featureFlags);
  const cookies: CookieOptions = { secure: config.cookieSecure, sessionTtlDays: config.sessionTtlDays };

  // ── feature modules ───────────────────────────────────
  const ssoClient = config.sso ? (deps.ssoClient ?? new HttpSsoClient(config.sso)) : undefined;
  const auth = new AuthService({
    repo: new AuthRepo(db),
    email,
    events,
    clock,
    sessionTtlDays: config.sessionTtlDays,
    sso: ssoClient,
    ssoCheckMs: (config.sso?.checkIntervalSec ?? 300) * 1000,
    log: (msg, err) => app.log.warn({ err }, msg),
  });
  const ledger = new LedgerService({ repo: new LedgerRepo(db), events, clock });
  const reports = new ReportsService(ledger);
  const savings = new SavingsService({ repo: new SavingsRepo(db), events, clock });

  events.on('entry.created', (e) => app.log.debug({ event: 'entry.created', entryId: e.entryId }, 'event'));

  await app.register(cookie);
  app.decorateRequest('user', undefined);
  app.decorateRequest('sessionId', undefined);
  app.decorateRequest('locale', 'th');

  app.addHook('onRequest', async (req) => {
    req.locale = localeFromHeader(req.headers['accept-language']);
    if (!req.url.startsWith('/api/')) return;

    // CSRF: double-submit cookie. Every state-changing API call must echo the cookie in a header.
    // Calls from note_me's server carry the shared client secret instead of cookies (see partner routes).
    if (req.url.startsWith(PARTNER_PREFIX + '/')) return;
    if (!SAFE_METHODS.has(req.method)) {
      const cookieToken = req.cookies[CSRF_COOKIE];
      const headerToken = req.headers[CSRF_HEADER];
      if (!cookieToken || typeof headerToken !== 'string' || cookieToken !== headerToken) {
        throw new AppError('CSRF_INVALID');
      }
    }

    const session = await auth.authenticate(req.cookies[SESSION_COOKIE]);
    if (session) {
      req.user = session.user;
      req.sessionId = session.sessionId;
      req.ssoSessionId = session.ssoSessionId;
      req.locale = session.user.locale;
    }
  });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    // Reset/verify links carry tokens in the URL — never leak them via Referer.
    reply.header('Referrer-Policy', 'no-referrer');
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    if (config.env === 'production') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      reply.header(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      );
    }
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    let appErr: AppError;
    if (isAppError(err)) {
      appErr = err;
    } else {
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      if (status < 500) {
        // Malformed JSON, payload too large, unsupported content type, …
        return reply.code(status).send(errorBody(new AppError('VALIDATION_FAILED'), req.locale));
      }
      req.log.error(err);
      appErr = new AppError('INTERNAL');
    }
    return reply.code(appErr.status).send(errorBody(appErr, req.locale));
  });

  // ── routes ────────────────────────────────────────────
  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });
  await app.register(
    authRoutes({
      auth,
      limiter,
      cookies,
      sso: config.sso && ssoClient ? { config: config.sso, client: ssoClient } : undefined,
      // The console provider only reaches people on a developer's own machine.
      sendsEmail: config.email.provider !== 'console' || config.env !== 'production',
      demoSeed: config.demoMode && !config.sso ? demoSeeder({ ledger, savings, clock }) : undefined,
    }),
    { prefix: '/api/v1/auth' },
  );
  await app.register(accountRoutes({ auth, limiter, flags }), { prefix: '/api/v1/account' });
  // Notes attached to entries live in note_me; only note_me sign-ins can make them.
  const notes = ssoClient
    ? {
        async create(ssoSessionId: string, note: NewNote) {
          try {
            return await ssoClient.createNote(ssoSessionId, note);
          } catch (err) {
            app.log.warn({ err }, 'note_me note create failed');
            throw new AppError('NOTES_UNREACHABLE');
          }
        },
        async live(ssoSessionId: string, noteIds: string[]) {
          try {
            return await ssoClient.liveNotes(ssoSessionId, noteIds);
          } catch (err) {
            app.log.warn({ err }, 'note_me note check failed');
            throw new AppError('NOTES_UNREACHABLE');
          }
        },
      }
    : undefined;
  await app.register(ledgerRoutes({ ledger, clock, notes }), { prefix: '/api/v1' });
  if (config.sso) {
    await app.register(partnerRoutes({ ledger, savings, auth, clientId: config.sso.clientId, secret: config.sso.clientSecret }), {
      prefix: PARTNER_PREFIX,
    });
  }
  await app.register(reportsRoutes({ reports, clock }), { prefix: '/api/v1/reports' });
  await app.register(savingsRoutes({ savings, notes }), { prefix: '/api/v1/savings' });

  // ── built frontend (production) ───────────────────────
  const webDist = config.webDistDir;
  const hasWeb = !!webDist && fs.existsSync(path.join(webDist, 'index.html'));
  if (hasWeb) {
    // Loaded only here: Vercel serves the web app itself, and its module loader cannot load this package.
    const { default: fastifyStatic } = await import('@fastify/static');
    await app.register(fastifyStatic, { root: webDist!, wildcard: false });
  }

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || !hasWeb || req.method !== 'GET') {
      return reply.code(404).send(errorBody(new AppError('NOT_FOUND'), req.locale));
    }
    return reply.sendFile('index.html'); // SPA fallback
  });

  return app;
}
