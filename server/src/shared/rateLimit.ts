import type { Db } from './db.js';
import { AppError } from './errors.js';
import { sha256 } from './security.js';

/**
 * Fixed-window rate limiter kept in the database, so the count holds across restarts
 * and when several copies of the server run at once (as on Vercel).
 */
export class RateLimiter {
  constructor(
    private db: Db,
    private enabled = true,
    private now: () => number = Date.now,
  ) {}

  /** Counts one attempt for `key`; throws RATE_LIMITED once `max` is exceeded within the window. */
  async hit(key: string, max: number, windowMs: number): Promise<void> {
    if (!this.enabled) return;
    const now = this.now();
    // Keys hold addresses and emails: only their hash is stored.
    const rows = await this.db.query<{ count: number }>(
      `INSERT INTO rate_limits AS r (key, count, reset_at) VALUES ($1, 1, $2)
       ON CONFLICT (key) DO UPDATE SET
         count    = CASE WHEN r.reset_at <= $3 THEN 1 ELSE r.count + 1 END,
         reset_at = CASE WHEN r.reset_at <= $3 THEN EXCLUDED.reset_at ELSE r.reset_at END
       RETURNING count`,
      [sha256(key), new Date(now + windowMs), new Date(now)],
    );
    const { count } = rows[0];
    if (count > max) throw new AppError('RATE_LIMITED');
    // Now and then, clear out windows that have ended.
    if (count === 1 && Math.random() < 0.02) await this.db.query('DELETE FROM rate_limits WHERE reset_at <= $1', [new Date(now)]);
  }
}
