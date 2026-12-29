import { describe, expect, it } from 'vitest';
import { computeBalance } from '../src/modules/reports/service.js';
import { localeFromHeader, t } from '../src/shared/i18n.js';
import { createPgliteDb } from '../src/shared/db.js';
import { migrateUp } from '../src/shared/migrate.js';
import { RateLimiter } from '../src/shared/rateLimit.js';
import { addMonths, currentMonth, isValidIsoDate, lastNMonths, monthRange, todayInBangkok } from '../src/shared/time.js';
import { renderEmail } from '../src/shared/email/index.js';

describe('balance formula', () => {
  it('balance = income − expense', () => {
    expect(computeBalance(3_000_000, 1_250_050)).toBe(1_749_950);
  });
  it('can go negative', () => {
    expect(computeBalance(100, 250)).toBe(-150);
  });
  it('is zero with no entries', () => {
    expect(computeBalance(0, 0)).toBe(0);
  });
});

describe('Bangkok dates', () => {
  it('23:59 Thai time on the last day stays in that month', () => {
    expect(todayInBangkok(new Date('2026-11-30T16:59:00Z'))).toBe('2026-11-30');
    expect(currentMonth(new Date('2026-11-30T16:59:00Z'))).toBe('2026-11');
  });
  it('00:01 Thai time belongs to the next month', () => {
    expect(todayInBangkok(new Date('2026-11-30T17:01:00Z'))).toBe('2026-12-01');
    expect(currentMonth(new Date('2026-11-30T17:01:00Z'))).toBe('2026-12');
  });
  it('new year boundary', () => {
    expect(currentMonth(new Date('2026-12-31T17:00:00Z'))).toBe('2027-01');
  });
  it('month helpers', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-01' });
    expect(lastNMonths(6, '2026-03')).toEqual(['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03']);
    expect(lastNMonths(12, '2026-12')).toHaveLength(12);
  });
  it('validates ISO dates (CE only)', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2028-02-29')).toBe(true);
    expect(isValidIsoDate('3569-12-02')).toBe(false); // a Buddhist-era year must never reach the API
    expect(isValidIsoDate('2026-1-2')).toBe(false);
  });
});

describe('i18n', () => {
  it('picks th/en from Accept-Language and falls back to Thai', () => {
    expect(localeFromHeader('en-US,en;q=0.9')).toBe('en');
    expect(localeFromHeader('th-TH')).toBe('th');
    expect(localeFromHeader('fr-FR,de;q=0.8')).toBe('th');
    expect(localeFromHeader('fr;q=0.9,en;q=0.5')).toBe('en');
    expect(localeFromHeader('ja-JP,ja;q=0.9,en;q=0.5')).toBe('ja');
    expect(localeFromHeader(undefined)).toBe('th');
  });
  it('translates with params', () => {
    expect(t('en', 'fields.FIELD_TOO_LONG', { max: 100 })).toBe('Must be at most 100 characters.');
    expect(t('ja', 'errors.AUTH_INVALID_CREDENTIALS')).toBe('メールアドレスまたはパスワードが違います。');
    expect(t('th', 'errors.AUTH_INVALID_CREDENTIALS')).toBe('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  });
  it('email has plain text and HTML in the chosen language', () => {
    const th = renderEmail('verifyEmail', 'th', 'https://x/verify?token=a&b');
    const en = renderEmail('verifyEmail', 'en', 'https://x/verify?token=a&b');
    expect(th.subject).toBe('ยืนยันอีเมลของคุณ');
    expect(en.subject).toBe('Verify your email');
    expect(en.text).toContain('https://x/verify?token=a&b');
    expect(en.html).toContain('token=a&amp;b');
  });
});

describe('rate limiter', () => {
  it('blocks after max hits within the window, then resets', async () => {
    let now = 0;
    const db = await createPgliteDb();
    await migrateUp(db);
    const rl = new RateLimiter(db, true, () => now);
    await rl.hit('k', 2, 1000);
    await rl.hit('k', 2, 1000);
    await expect(rl.hit('k', 2, 1000)).rejects.toThrow('RATE_LIMITED');
    await rl.hit('other', 2, 1000);
    now = 1001;
    await rl.hit('k', 2, 1000);
    await db.close();
  });
});
