import type { Db } from '../../shared/db.js';
import type { Locale } from '../../shared/i18n.js';

/** The auth module owns `users`, `auth_tokens` and `sessions`. Other modules go through AuthService. */
export interface UserRow {
  id: string;
  email: string;
  passwordHash: string;
  locale: Locale;
  emailVerifiedAt: Date | null;
  settings: Record<string, unknown>;
  createdAt: Date;
  ssoSubject: string | null;
}

export interface SessionRow {
  sessionId: string;
  userId: string;
  ssoSessionId: string | null;
  ssoCheckedAt: Date | null;
}

/** Stored as the password of accounts made through note_me and of trial accounts: never matches (it is not an argon2 hash). */
export const NO_PASSWORD = '!sso';

export type TokenPurpose = 'verify_email' | 'reset_password';

const USER_COLS = `id, email, password_hash AS "passwordHash", locale,
  email_verified_at AS "emailVerifiedAt", settings, created_at AS "createdAt", sso_subject AS "ssoSubject"`;

export class AuthRepo {
  constructor(private db: Db) {}

  async findUserByEmail(email: string): Promise<UserRow | undefined> {
    const rows = await this.db.query<UserRow>(
      `SELECT ${USER_COLS} FROM users WHERE email = $1 AND deleted_at IS NULL`,
      [email],
    );
    return rows[0];
  }

  async findUserById(id: string): Promise<UserRow | undefined> {
    const rows = await this.db.query<UserRow>(
      `SELECT ${USER_COLS} FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    return rows[0];
  }

  async findUserBySsoSubject(subject: string): Promise<UserRow | undefined> {
    const rows = await this.db.query<UserRow>(
      `SELECT ${USER_COLS} FROM users WHERE sso_subject = $1 AND deleted_at IS NULL`,
      [subject],
    );
    return rows[0];
  }

  /** Links an account to its note_me account; the email is confirmed by note_me. */
  async linkSso(id: string, subject: string, now: Date): Promise<UserRow | undefined> {
    const rows = await this.db.query<UserRow>(
      `UPDATE users SET sso_subject = $2, email_verified_at = COALESCE(email_verified_at, $3), updated_at = $3
       WHERE id = $1 AND deleted_at IS NULL RETURNING ${USER_COLS}`,
      [id, subject, now],
    );
    return rows[0];
  }

  /** Follows an email change made at note_me. */
  async updateEmail(id: string, email: string, now: Date): Promise<UserRow | undefined> {
    const rows = await this.db.query<UserRow>(
      `UPDATE users SET email = $2, email_verified_at = $3, updated_at = $3
       WHERE id = $1 AND deleted_at IS NULL RETURNING ${USER_COLS}`,
      [id, email, now],
    );
    return rows[0];
  }

  async createSsoUser(u: { email: string; locale: Locale; subject: string }, now: Date): Promise<UserRow> {
    const rows = await this.db.query<UserRow>(
      `INSERT INTO users (email, password_hash, locale, email_verified_at, sso_subject)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${USER_COLS}`,
      [u.email, NO_PASSWORD, u.locale, now, u.subject],
    );
    return rows[0];
  }

  async createUser(u: { email: string; passwordHash: string; locale: Locale }): Promise<UserRow> {
    const rows = await this.db.query<UserRow>(
      `INSERT INTO users (email, password_hash, locale) VALUES ($1, $2, $3) RETURNING ${USER_COLS}`,
      [u.email, u.passwordHash, u.locale],
    );
    return rows[0];
  }

  /** A trial account (demo mode): marked in `settings`, and has no password. */
  async createDemoUser(u: { email: string; locale: Locale }, now: Date): Promise<UserRow> {
    const rows = await this.db.query<UserRow>(
      `INSERT INTO users (email, password_hash, locale, email_verified_at, settings, created_at)
       VALUES ($1, $2, $3, $4, '{"demo": true}'::jsonb, $4) RETURNING ${USER_COLS}`,
      [u.email, NO_PASSWORD, u.locale, now],
    );
    return rows[0];
  }

  /** Permanently removes trial accounts made before `before`, with all their data. */
  async deleteDemoUsers(before: Date): Promise<void> {
    await this.db.query(`DELETE FROM users WHERE settings @> '{"demo": true}'::jsonb AND created_at < $1`, [before]);
  }

  async updateUser(
    id: string,
    patch: { passwordHash?: string; locale?: Locale; emailVerifiedAt?: Date },
    now: Date,
  ): Promise<UserRow | undefined> {
    const rows = await this.db.query<UserRow>(
      `UPDATE users SET
         password_hash     = COALESCE($2, password_hash),
         locale            = COALESCE($3, locale),
         email_verified_at = COALESCE($4, email_verified_at),
         updated_at        = $5
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING ${USER_COLS}`,
      [id, patch.passwordHash ?? null, patch.locale ?? null, patch.emailVerifiedAt ?? null, now],
    );
    return rows[0];
  }

  // ── tokens ──────────────────────────────────────────────

  async createToken(userId: string, purpose: TokenPurpose, tokenHash: string, expiresAt: Date) {
    await this.db.query(
      'INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1, $2, $3, $4)',
      [userId, purpose, tokenHash, expiresAt],
    );
  }

  /** Makes every outstanding token of this purpose unusable (e.g. when a new one is issued). */
  async invalidateTokens(userId: string, purpose: TokenPurpose, now: Date) {
    await this.db.query(
      'UPDATE auth_tokens SET used_at = $3 WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL',
      [userId, purpose, now],
    );
  }

  /** Atomically marks a valid token as used. Returns its user id, or undefined if invalid/expired/used. */
  async consumeToken(tokenHash: string, purpose: TokenPurpose, now: Date): Promise<string | undefined> {
    const rows = await this.db.query<{ userId: string }>(
      `UPDATE auth_tokens SET used_at = $3
       WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > $3
       RETURNING user_id AS "userId"`,
      [tokenHash, purpose, now],
    );
    return rows[0]?.userId;
  }

  // ── sessions ────────────────────────────────────────────

  async createSession(userId: string, tokenHash: string, expiresAt: Date, userAgent?: string, sso?: { sessionId: string; checkedAt: Date }) {
    await this.db.query(
      'INSERT INTO sessions (user_id, token_hash, expires_at, user_agent, sso_session_id, sso_checked_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [userId, tokenHash, expiresAt, userAgent?.slice(0, 300) ?? null, sso?.sessionId ?? null, sso?.checkedAt ?? null],
    );
  }

  async findSession(tokenHash: string, now: Date): Promise<SessionRow | undefined> {
    const rows = await this.db.query<SessionRow>(
      `SELECT s.id AS "sessionId", s.user_id AS "userId", s.sso_session_id AS "ssoSessionId", s.sso_checked_at AS "ssoCheckedAt"
       FROM sessions s JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2`,
      [tokenHash, now],
    );
    return rows[0];
  }

  async markSsoChecked(sessionId: string, now: Date) {
    await this.db.query('UPDATE sessions SET sso_checked_at = $2 WHERE id = $1', [sessionId, now]);
  }

  async revokeSessionById(sessionId: string, now: Date) {
    await this.db.query('UPDATE sessions SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL', [sessionId, now]);
  }

  async revokeSession(tokenHash: string, now: Date) {
    await this.db.query('UPDATE sessions SET revoked_at = $2 WHERE token_hash = $1 AND revoked_at IS NULL', [
      tokenHash,
      now,
    ]);
  }

  async revokeUserSessions(userId: string, now: Date, exceptSessionId?: string) {
    await this.db.query(
      `UPDATE sessions SET revoked_at = $2
       WHERE user_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR id <> $3::uuid)`,
      [userId, now, exceptSessionId ?? null],
    );
  }
}
