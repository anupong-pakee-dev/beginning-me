import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from './errors.js';
import type { Locale } from './i18n.js';

export interface PublicUser {
  id: string;
  email: string;
  locale: Locale;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  settings: Record<string, unknown>;
  createdAt: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: PublicUser;
    sessionId?: string;
    /** The note_me session behind this sign-in (single sign-on only). */
    ssoSessionId?: string | null;
    locale: Locale;
  }
}

/** Not plain "sid": note_me uses that name, and both apps share the cookie jar on localhost. */
export const SESSION_COOKIE = 'budget_sid';
export const CSRF_COOKIE = 'csrf_token';
export const CSRF_HEADER = 'x-csrf-token';

/** Every ledger/reports/savings/account handler starts here: no user, no data. */
export function requireUser(req: FastifyRequest): { user: PublicUser; sessionId: string } {
  if (!req.user || !req.sessionId) throw new AppError('AUTH_UNAUTHENTICATED');
  return { user: req.user, sessionId: req.sessionId };
}

export interface CookieOptions {
  secure: boolean;
  sessionTtlDays: number;
}

export function setSessionCookie(reply: FastifyReply, token: string, opts: CookieOptions) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    secure: opts.secure,
    sameSite: 'lax',
    maxAge: opts.sessionTtlDays * 24 * 60 * 60,
  });
}

export function clearSessionCookie(reply: FastifyReply, opts: CookieOptions) {
  reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, secure: opts.secure, sameSite: 'lax' });
}

export function clientIp(req: FastifyRequest): string {
  return req.ip ?? 'unknown';
}
