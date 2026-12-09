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
import type { RateLimiter } from '../../shared/rateLimit.js';
import { randomToken } from '../../shared/security.js';
import { emailSchema, localeSchema, parse, passwordSchema, tokenSchema } from '../../shared/validation.js';
import type { AuthService } from './service.js';

const MIN = 60_000;

export function authRoutes(deps: {
  auth: AuthService;
  limiter: RateLimiter;
  cookies: CookieOptions;
}): FastifyPluginAsync {
  const { auth, limiter, cookies } = deps;

  return async (app) => {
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
      limiter.hit(`register:${clientIp(req)}`, 10, 60 * MIN);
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

    app.post('/verify-email', async (req) => {
      const { token } = parse(z.object({ token: tokenSchema }), req.body);
      await auth.verifyEmail(token);
      return { ok: true };
    });

    app.post('/resend-verification', async (req) => {
      const { user } = requireUser(req);
      limiter.hit(`resend:${user.id}`, 3, 15 * MIN);
      await auth.resendVerification(user.id);
      return { ok: true };
    });

    app.post('/login', async (req, reply) => {
      const body = parse(
        z.object({ email: emailSchema, password: z.string({ error: 'FIELD_REQUIRED' }).min(1, { error: 'FIELD_REQUIRED' }).max(200), locale: localeSchema.optional() }),
        req.body,
      );
      limiter.hit(`login:ip:${clientIp(req)}`, 20, 15 * MIN);
      limiter.hit(`login:email:${body.email}`, 10, 15 * MIN);
      const { user, sessionToken } = await auth.login(body, req.headers['user-agent']);
      setSessionCookie(reply, sessionToken, cookies);
      return { user };
    });

    app.post('/logout', async (req, reply) => {
      await auth.logout(req.cookies[SESSION_COOKIE]);
      clearSessionCookie(reply, cookies);
      return { ok: true };
    });

    app.post('/forgot-password', async (req) => {
      const { email } = parse(z.object({ email: emailSchema }), req.body);
      limiter.hit(`forgot:ip:${clientIp(req)}`, 10, 15 * MIN);
      limiter.hit(`forgot:email:${email}`, 3, 15 * MIN);
      await auth.forgotPassword(email);
      return { ok: true };
    });

    app.post('/reset-password', async (req, reply) => {
      limiter.hit(`reset:${clientIp(req)}`, 10, 15 * MIN);
      const { token, password } = parse(z.object({ token: tokenSchema, password: passwordSchema }), req.body);
      await auth.resetPassword(token, password);
      clearSessionCookie(reply, cookies);
      return { ok: true };
    });
  };
}
