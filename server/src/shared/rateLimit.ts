import { AppError } from './errors.js';

/**
 * Fixed-window, in-memory rate limiter. Good for a single instance; swap for a
 * shared store (e.g. Redis) behind the same interface when running several.
 */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private enabled = true,
    private now: () => number = Date.now,
  ) {}

  /** Counts one attempt for `key`; throws RATE_LIMITED once `max` is exceeded within the window. */
  hit(key: string, max: number, windowMs: number): void {
    if (!this.enabled) return;
    const t = this.now();
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + windowMs });
      this.sweep(t);
      return;
    }
    cur.count += 1;
    if (cur.count > max) throw new AppError('RATE_LIMITED');
  }

  private sweep(t: number) {
    if (this.hits.size < 10_000) return;
    for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
  }
}
