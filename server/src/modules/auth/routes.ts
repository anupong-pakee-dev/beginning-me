import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  CSRF_COOKIE,
  SESSION_COOKIE,
  clearSessionCookie,
  clientIp,
  requireUser,
  setSessionCookie,
  type CookieOptions,
} from '../../shared/http.js';
import type { SsoConfig } from '../../config.js';
import { AppError } from '../../shared/errors.js';
import type { RateLimiter } from '../../shared/rateLimit.js';
import { randomToken } from '../../shared/security.js';
import { emailSchema, localeSchema, parse, passwordSchema, tokenSchema } from '../../shared/validation.js';
import type { AuthService, DemoSeed } from './service.js';
import { authorizeUrl, pkcePair, type SsoClient } from './sso.js';

const MIN = 60_000;
const SSO_COOKIE = 'budget_sso';
const SSO_COOKIE_PATH = '/api/v1/auth/sso';

/** Only a path inside this app (never another site) may be the page to return to. */
export function safeNext(next: unknown): string {
  return typeof next === 'string' && /^\/(?![\/\\])/.test(next) && !next.startsWith('/api/') && next.length <= 500 ? next : '/';
}

export function authRoutes(deps: {
  auth: AuthService;
  limiter: RateLimiter;
  cookies: CookieOptions;
  sso?: { config: SsoConfig; client: SsoClient };
  /** Whether verification and password-reset emails really reach people. */
  sendsEmail: boolean;
  /** Set in demo mode: fills a new trial account with sample data. */
  demoSeed?: DemoSeed;
}): FastifyPluginAsync {
  const { auth, limiter, cookies, sso, sendsEmail, demoSeed } = deps;

  /** With note_me sign-in on, this app has no passwords of its own: it only passes them on at sign-in. */
  const passwordSignIn = () => {
    if (sso) throw new AppError('AUTH_SSO_ONLY');
  };

  return async (app) => {
    /** Tells the web app how people sign in here. */
    app.get('/config', async () => ({
      sso: sso
        ? {
            provider: 'note_me',
            /** Opens note_me signed in as this person (it comes by /sso/notes below); add #/note/<id> for one note. */
            appUrl: `${sso.config.issuer}/sso/enter`,
            accountUrl: `${sso.config.issuer}/sso/enter#/settings`,
            registerUrl: `${sso.config.issuer}/register`,
            forgotUrl: `${sso.config.issuer}/forgot-password`,
          }
        : null,
      demo: !!demoSeed,
      email: sendsEmail,
    }));

    if (sso) {
      /** Step 1: send the browser to note_me, remembering state + PKCE verifier in a short-lived cookie. */
      app.get('/sso/start', async (req, reply) => {
        await limiter.hit(`sso:${clientIp(req)}`, 60, 15 * MIN);
        const state = randomToken(24);
        const { verifier, challenge } = pkcePair();
        const next = safeNext((req.query as { next?: unknown }).next);
        reply.setCookie(SSO_COOKIE, JSON.stringify({ state, verifier, next }), {
          path: SSO_COOKIE_PATH,
          httpOnly: true,
          secure: cookies.secure,
          sameSite: 'lax', // sent on the top-level redirect back from note_me
          maxAge: 10 * 60,
        });
        return reply.redirect(authorizeUrl(sso.config, state, challenge));
      });

      /** Step 3: note_me sends the browser back with a one-time code. */
      app.get('/sso/callback', async (req, reply) => {
        const q = req.query as { code?: unknown; state?: unknown };
        const raw = req.cookies[SSO_COOKIE];
        reply.clearCookie(SSO_COOKIE, { path: SSO_COOKIE_PATH, httpOnly: true, secure: cookies.secure, sameSite: 'lax' });
        let saved: { state?: unknown; verifier?: unknown; next?: unknown } = {};
        try {
          saved = raw ? JSON.parse(raw) : {};
        } catch {
          // a damaged cookie fails the state check below
        }
        const fail = () => reply.redirect('/login?sso_error=1');
        if (
          typeof q.code !== 'string' ||
          typeof q.state !== 'string' ||
          typeof saved.state !== 'string' ||
          typeof saved.verifier !== 'string' ||
          q.state !== saved.state
        ) {
          return fail();
        }
        try {
          const grant = await sso.client.exchange(q.code, saved.verifier);
          const { sessionToken } = await auth.ssoSignIn(grant, req.headers['user-agent']);
          setSessionCookie(reply, sessionToken, cookies);
        } catch (err) {
          req.log.warn({ err }, 'note_me sign-in failed');
          return fail();
        }
        return reply.redirect(safeNext(saved.next));
      });

      /**
       * On the way to note_me: its page sends the browser here to be signed in there too. The code goes
       * only to note_me, in the fragment, and works only for the page that made the challenge.
       */
      app.get('/sso/notes', async (req, reply) => {
        const q = req.query as { state?: unknown; code_challenge?: unknown };
        const back = (params: Record<string, string>) => reply.redirect(`${sso.config.issuer}/sso/enter#${new URLSearchParams(params)}`);
        const valid = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{43}$/.test(v);
        if (!req.user || !req.ssoSessionId || !valid(q.state) || !valid(q.code_challenge)) return back({ error: '1' });
        try {
          await limiter.hit(`handoff:${req.user.id}`, 60, 15 * MIN);
          return back({ code: await sso.client.handoff(req.ssoSessionId, q.code_challenge), state: q.state });
        } catch (err) {
          req.log.warn({ err }, 'opening note_me signed in failed');
          return back({ error: '1' });
        }
      });
    }


    /** Issues the CSRF double-submit cookie; the web app calls this before its first write. */
    app.get('/csrf', async (req, reply) => {
      let token = req.cookies[CSRF_COOKIE];
      if (!token) {
        token = randomToken(24);
        reply.setCookie(CSRF_COOKIE, token, { path: '/', sameSite: 'strict', secure: cookies.secure, httpOnly: false });
      }
      return { csrfToken: token };
    });

    app.post('/register', async (req, reply) => {
      passwordSignIn();
      await limiter.hit(`register:${clientIp(req)}`, 10, 60 * MIN);
      const body = parse(
        z.object({ email: emailSchema, password: passwordSchema, locale: localeSchema.optional() }),
        req.body,
      );
      const { user, sessionToken } = await auth.register(
        { ...body, locale: body.locale ?? req.locale },
        req.headers['user-agent'],
      );
      setSessionCookie(reply, sessionToken, cookies);
      return reply.code(201).send({ user });
    });

    if (demoSeed) {
      /** Opens a trial account: no email or password, sample data, gone after a week. */
      app.post('/demo', async (req, reply) => {
        await limiter.hit(`demo:${clientIp(req)}`, 10, 60 * MIN);
        await limiter.hit('demo:all', 300, 60 * MIN); // keeps a small free database from being filled up
        const body = parse(z.object({ locale: localeSchema.optional() }), req.body);
        const { user, sessionToken } = await auth.startDemo(body.locale ?? req.locale, demoSeed, req.headers['user-agent']);
        setSessionCookie(reply, sessionToken, cookies);
        return reply.code(201).send({ user });
      });
    }

    app.post('/verify-email', async (req) => {
      passwordSignIn();
      const { token } = parse(z.object({ token: tokenSchema }), req.body);
      await auth.verifyEmail(token);
      return { ok: true };
    });

    app.post('/resend-verification', async (req) => {
      passwordSignIn();
      const { user } = requireUser(req);
      await limiter.hit(`resend:${user.id}`, 3, 15 * MIN);
      await auth.resendVerification(user.id);
      return { ok: true };
    });

    app.post('/login', async (req, reply) => {
      const body = parse(
        z.object({ email: emailSchema, password: z.string({ error: 'FIELD_REQUIRED' }).min(1, { error: 'FIELD_REQUIRED' }).max(200), locale: localeSchema.optional() }),
        req.body,
      );
      await limiter.hit(`login:ip:${clientIp(req)}`, 20, 15 * MIN);
      await limiter.hit(`login:email:${body.email}`, 10, 15 * MIN);
      const { user, sessionToken } = sso
        ? await auth.ssoPasswordSignIn({ ...body, ip: clientIp(req) }, req.headers['user-agent'])
        : await auth.login(body, req.headers['user-agent']);
      setSessionCookie(reply, sessionToken, cookies);
      return { user };
    });

    app.post('/logout', async (req, reply) => {
      await auth.logout(req.cookies[SESSION_COOKIE]);
      clearSessionCookie(reply, cookies);
      return { ok: true };
    });

    app.post('/forgot-password', async (req) => {
      passwordSignIn();
      const { email } = parse(z.object({ email: emailSchema }), req.body);
      await limiter.hit(`forgot:ip:${clientIp(req)}`, 10, 15 * MIN);
      await limiter.hit(`forgot:email:${email}`, 3, 15 * MIN);
      await auth.forgotPassword(email);
      return { ok: true };
    });

    app.post('/reset-password', async (req, reply) => {
      passwordSignIn();
      await limiter.hit(`reset:${clientIp(req)}`, 10, 15 * MIN);
      const { token, password } = parse(z.object({ token: tokenSchema, password: passwordSchema }), req.body);
      await auth.resetPassword(token, password);
      clearSessionCookie(reply, cookies);
      return { ok: true };
    });
  };
}
