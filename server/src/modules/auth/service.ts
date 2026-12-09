import type { EmailService } from '../../shared/email/index.js';
import { AppError } from '../../shared/errors.js';
import type { EventBus } from '../../shared/events.js';
import type { PublicUser } from '../../shared/http.js';
import type { Locale } from '../../shared/i18n.js';
import { getDummyHash, hashPassword, randomToken, sha256, verifyPassword } from '../../shared/security.js';
import type { Clock } from '../../shared/time.js';
import type { AuthRepo, UserRow } from './repo.js';

export const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // ≈ 24 hours
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // ≈ 30 minutes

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

  private async startSession(userId: string, userAgent?: string): Promise<string> {
    const token = randomToken();
    const expires = new Date(this.now().getTime() + this.d.sessionTtlDays * 86_400_000);
    await this.d.repo.createSession(userId, sha256(token), expires, userAgent);
    return token;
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
    if (sessionToken) await this.d.repo.revokeSession(sha256(sessionToken), this.now());
  }

  async authenticate(sessionToken: string | undefined): Promise<{ user: PublicUser; sessionId: string } | undefined> {
    if (!sessionToken) return undefined;
    const session = await this.d.repo.findSession(sha256(sessionToken), this.now());
    if (!session) return undefined;
    const user = await this.d.repo.findUserById(session.userId);
    return user ? { user: toPublicUser(user), sessionId: session.sessionId } : undefined;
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
    if (!user || !user.emailVerifiedAt) return;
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
