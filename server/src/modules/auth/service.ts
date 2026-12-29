import { randomUUID } from 'node:crypto';
import type { EmailService } from '../../shared/email/index.js';
import { AppError, type ErrorCode } from '../../shared/errors.js';
import type { EventBus } from '../../shared/events.js';
import type { PublicUser } from '../../shared/http.js';
import { DEFAULT_LOCALE, isLocale, type Locale } from '../../shared/i18n.js';
import { getDummyHash, hashPassword, randomToken, sha256, verifyPassword } from '../../shared/security.js';
import type { Clock } from '../../shared/time.js';
import type { AuthRepo, UserRow } from './repo.js';
import { SsoError, type SsoClient, type SsoGrant, type SsoUser } from './sso.js';

export const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // ≈ 24 hours
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // ≈ 30 minutes

/** How long a trial account (demo mode) lasts. */
export const DEMO_DAYS = 7;

/** note_me's reasons for refusing a sign-in that the person can do something about. */
const SSO_SIGN_IN_ERRORS: Record<string, ErrorCode> = {
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_RATE_LIMITED: 'RATE_LIMITED',
  ACCOUNT_SUSPENDED: 'AUTH_SUSPENDED',
  EMAIL_NOT_VERIFIED: 'AUTH_EMAIL_UNVERIFIED',
};

/** Fills a new trial account with sample data. */
export type DemoSeed = (userId: string, locale: Locale) => Promise<void>;

export function toPublicUser(u: UserRow): PublicUser {
  const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
  return {
    id: u.id,
    email: u.email,
    locale: u.locale,
    emailVerified: !!u.emailVerifiedAt,
    emailVerifiedAt: iso(u.emailVerifiedAt),
    settings: u.settings ?? {},
    createdAt: iso(u.createdAt)!,
  };
}

interface Deps {
  repo: AuthRepo;
  email: EmailService;
  events: EventBus;
  clock: Clock;
  sessionTtlDays: number;
  /** Set when sign-in goes through note_me. */
  sso?: SsoClient;
  /** How long a note_me check stays good before the next request asks again. */
  ssoCheckMs?: number;
  log?: (msg: string, err?: unknown) => void;
}

export interface SessionResult {
  user: PublicUser;
  sessionToken: string;
}

export class AuthService {
  constructor(private d: Deps) {}

  private now() {
    return this.d.clock.now();
  }

  private async startSession(
    userId: string,
    userAgent?: string,
    ssoSessionId?: string,
    days = this.d.sessionTtlDays,
  ): Promise<string> {
    const token = randomToken();
    const expires = new Date(this.now().getTime() + days * 86_400_000);
    const sso = ssoSessionId ? { sessionId: ssoSessionId, checkedAt: this.now() } : undefined;
    await this.d.repo.createSession(userId, sha256(token), expires, userAgent, sso);
    return token;
  }

  get ssoEnabled(): boolean {
    return !!this.d.sso;
  }

  /** Keeps the email in step with note_me (an address taken by another account here is left alone). */
  private async syncFromSso(user: UserRow, sso: SsoUser): Promise<UserRow> {
    const email = sso.email.trim().toLowerCase();
    if (email === user.email) return user;
    try {
      return (await this.d.repo.updateEmail(user.id, email, this.now())) ?? user;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return user;
      throw err;
    }
  }

  /**
   * Signs in with what note_me returned. The account is found by its note_me id; the first
   * time, by email (note_me has confirmed it), so existing data stays with its owner.
   */
  async ssoSignIn(grant: SsoGrant, userAgent?: string): Promise<SessionResult> {
    const sso = grant.user;
    const email = sso.email.trim().toLowerCase();
    let user = await this.d.repo.findUserBySsoSubject(sso.id);
    if (user) {
      user = await this.syncFromSso(user, sso);
    } else {
      const byEmail = await this.d.repo.findUserByEmail(email);
      if (byEmail?.ssoSubject) throw new AppError('SSO_FAILED'); // already linked to a different note_me account
      user = byEmail
        ? await this.d.repo.linkSso(byEmail.id, sso.id, this.now())
        : await this.d.repo.createSsoUser({ email, locale: isLocale(sso.locale) ? sso.locale : DEFAULT_LOCALE, subject: sso.id }, this.now());
      if (!user) throw new AppError('SSO_FAILED');
      await this.d.events.emit('user.registered', { userId: user.id });
    }
    return { user: toPublicUser(user), sessionToken: await this.startSession(user.id, userAgent, grant.sessionId) };
  }

  /** This app's own sign-in page while accounts live at note_me, which checks the password. */
  async ssoPasswordSignIn(input: { email: string; password: string; ip: string; locale?: Locale }, userAgent?: string): Promise<SessionResult> {
    let grant: SsoGrant;
    try {
      grant = await this.d.sso!.signIn({ email: input.email, password: input.password, ip: input.ip, userAgent });
    } catch (err) {
      const known = err instanceof SsoError && err.code ? SSO_SIGN_IN_ERRORS[err.code] : undefined;
      if (known) throw new AppError(known);
      this.d.log?.('note_me sign-in failed', err);
      throw new AppError('SSO_FAILED');
    }
    const result = await this.ssoSignIn(grant, userAgent);
    if (!input.locale || input.locale === result.user.locale) return result;
    const user = await this.d.repo.updateUser(result.user.id, { locale: input.locale }, this.now());
    return user ? { ...result, user: toPublicUser(user) } : result;
  }

  /** The budget account linked to a note_me account, for calls from note_me's server. */
  async userIdForSsoSubject(subject: string): Promise<string | undefined> {
    return (await this.d.repo.findUserBySsoSubject(subject))?.id;
  }

  private async issueToken(user: UserRow, purpose: 'verify_email' | 'reset_password') {
    const token = randomToken();
    const ttl = purpose === 'verify_email' ? VERIFY_TOKEN_TTL_MS : RESET_TOKEN_TTL_MS;
    await this.d.repo.invalidateTokens(user.id, purpose, this.now());
    await this.d.repo.createToken(user.id, purpose, sha256(token), new Date(this.now().getTime() + ttl));
    const path = purpose === 'verify_email' ? '/verify-email' : '/reset-password';
    await this.d.email.send(
      user.email,
      user.locale,
      purpose === 'verify_email' ? 'verifyEmail' : 'resetPassword',
      `${path}?token=${encodeURIComponent(token)}`,
    );
  }

  async register(input: { email: string; password: string; locale: Locale }, userAgent?: string): Promise<SessionResult> {
    if (await this.d.repo.findUserByEmail(input.email)) throw new AppError('AUTH_EMAIL_TAKEN');
    let user: UserRow;
    try {
      user = await this.d.repo.createUser({
        email: input.email,
        passwordHash: await hashPassword(input.password),
        locale: input.locale,
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new AppError('AUTH_EMAIL_TAKEN');
      throw err;
    }
    await this.issueToken(user, 'verify_email');
    await this.d.events.emit('user.registered', { userId: user.id });
    return { user: toPublicUser(user), sessionToken: await this.startSession(user.id, userAgent) };
  }

  /** Opens a new trial account with sample data, and clears out expired ones. */
  async startDemo(locale: Locale, seed: DemoSeed, userAgent?: string): Promise<SessionResult> {
    await this.d.repo.deleteDemoUsers(new Date(this.now().getTime() - DEMO_DAYS * 86_400_000));
    const user = await this.d.repo.createDemoUser({ email: `demo-${randomUUID().slice(0, 13)}@demo.invalid`, locale }, this.now());
    await seed(user.id, locale);
    return { user: toPublicUser(user), sessionToken: await this.startSession(user.id, userAgent, undefined, DEMO_DAYS) };
  }

  async login(input: { email: string; password: string; locale?: Locale }, userAgent?: string): Promise<SessionResult> {
    let user = await this.d.repo.findUserByEmail(input.email);
    // Always run a hash check so response time doesn't reveal whether the email exists.
    const ok = await verifyPassword(user?.passwordHash ?? (await getDummyHash()), input.password);
    if (!user || !ok) throw new AppError('AUTH_INVALID_CREDENTIALS');
    if (input.locale && input.locale !== user.locale) {
      user = (await this.d.repo.updateUser(user.id, { locale: input.locale }, this.now())) ?? user;
    }
    return { user: toPublicUser(user), sessionToken: await this.startSession(user.id, userAgent) };
  }

  async logout(sessionToken: string | undefined) {
    if (!sessionToken) return;
    const session = await this.d.repo.findSession(sha256(sessionToken), this.now());
    await this.d.repo.revokeSession(sha256(sessionToken), this.now());
    if (session?.ssoSessionId && this.d.sso) {
      // Best effort: if note_me is unreachable its session still expires on its own.
      await this.d.sso.revoke(session.ssoSessionId).catch((err) => this.d.log?.('note_me sign-out failed', err));
    }
  }

  async authenticate(
    sessionToken: string | undefined,
  ): Promise<{ user: PublicUser; sessionId: string; ssoSessionId: string | null } | undefined> {
    if (!sessionToken) return undefined;
    const session = await this.d.repo.findSession(sha256(sessionToken), this.now());
    if (!session) return undefined;
    let user = await this.d.repo.findUserById(session.userId);
    if (!user) return undefined;

    // A note_me sign-in stays valid only while note_me's session does (sign-out there,
    // password change, suspension, deleted account). Checked every few minutes, not per request.
    const sso = this.d.sso;
    if (session.ssoSessionId && sso) {
      const checkedAt = session.ssoCheckedAt ? new Date(session.ssoCheckedAt).getTime() : 0;
      if (this.now().getTime() - checkedAt >= (this.d.ssoCheckMs ?? 300_000)) {
        try {
          const r = await sso.check(session.ssoSessionId);
          if (!r.active) {
            await this.d.repo.revokeSessionById(session.sessionId, this.now());
            return undefined;
          }
          await this.d.repo.markSsoChecked(session.sessionId, this.now());
          user = await this.syncFromSso(user, r.user);
        } catch (err) {
          // note_me unreachable: keep working and ask again on the next request.
          this.d.log?.('note_me session check failed', err);
        }
      }
    }
    return { user: toPublicUser(user), sessionId: session.sessionId, ssoSessionId: session.ssoSessionId };
  }

  async verifyEmail(token: string): Promise<void> {
    const userId = await this.d.repo.consumeToken(sha256(token), 'verify_email', this.now());
    if (!userId) throw new AppError('AUTH_TOKEN_INVALID');
    const user = await this.d.repo.findUserById(userId);
    if (user && !user.emailVerifiedAt) await this.d.repo.updateUser(userId, { emailVerifiedAt: this.now() }, this.now());
  }

  async resendVerification(userId: string): Promise<void> {
    const user = await this.d.repo.findUserById(userId);
    if (!user) throw new AppError('AUTH_UNAUTHENTICATED');
    if (user.emailVerifiedAt) throw new AppError('AUTH_ALREADY_VERIFIED');
    await this.issueToken(user, 'verify_email');
  }

  /** Same outcome whether or not the account exists. Only verified emails receive a link. */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.d.repo.findUserByEmail(email);
    if (!user || !user.emailVerifiedAt || user.settings?.demo) return;
    await this.issueToken(user, 'reset_password');
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const userId = await this.d.repo.consumeToken(sha256(token), 'reset_password', this.now());
    if (!userId) throw new AppError('AUTH_TOKEN_INVALID');
    await this.setPassword(userId, newPassword);
  }

  // ── used by the account module ─────────────────────────

  async getUser(userId: string): Promise<PublicUser> {
    const user = await this.d.repo.findUserById(userId);
    if (!user) throw new AppError('AUTH_UNAUTHENTICATED');
    return toPublicUser(user);
  }

  async updateLocale(userId: string, locale: Locale): Promise<PublicUser> {
    const user = await this.d.repo.updateUser(userId, { locale }, this.now());
    if (!user) throw new AppError('AUTH_UNAUTHENTICATED');
    return toPublicUser(user);
  }

  async changePassword(userId: string, currentSessionId: string, current: string, next: string): Promise<void> {
    const user = await this.d.repo.findUserById(userId);
    if (!user) throw new AppError('AUTH_UNAUTHENTICATED');
    if (!(await verifyPassword(user.passwordHash, current))) throw new AppError('AUTH_WRONG_PASSWORD');
    await this.setPassword(userId, next, currentSessionId);
  }

  /** Sets a new password, signs out every other session and notifies the user. */
  private async setPassword(userId: string, password: string, keepSessionId?: string) {
    const user = await this.d.repo.updateUser(userId, { passwordHash: await hashPassword(password) }, this.now());
    if (!user) throw new AppError('AUTH_TOKEN_INVALID');
    await this.d.repo.revokeUserSessions(userId, this.now(), keepSessionId);
    await this.d.repo.invalidateTokens(userId, 'reset_password', this.now());
    await this.d.email.send(user.email, user.locale, 'passwordChanged', '/');
    await this.d.events.emit('user.passwordChanged', { userId });
  }
}
