/**
 * All "which day / which month" decisions use Asia/Bangkok so that months match
 * what users expect, with no shift around midnight. Dates are ISO (Gregorian/CE) only;
 * Buddhist-era years exist purely in the display layer.
 */
export const APP_TIME_ZONE = 'Asia/Bangkok';

export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

const ymd = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 'YYYY-MM-DD' of the given instant in Bangkok. */
export function todayInBangkok(now: Date = new Date()): string {
  return ymd.format(now);
}

export function currentMonth(now: Date = new Date()): string {
  return todayInBangkok(now).slice(0, 7);
}

export function isValidIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  // Upper bound 2200 rejects Buddhist-era years (BE 2443+ = CE 1900+) sent by mistake.
  return y >= 1900 && y <= 2200 && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidMonth(v: string): boolean {
  return /^\d{4}-\d{2}$/.test(v) && isValidIsoDate(`${v}-01`);
}

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** Days from one ISO date to another. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function addDays(iso: string, delta: number): string {
  return new Date(Date.parse(iso) + delta * 86_400_000).toISOString().slice(0, 10);
}

/** Half-open date range [from, to) covering the month. */
export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${addMonths(month, 1)}-01` };
}

/** The last `n` months ending with `endMonth`, oldest first. */
export function lastNMonths(n: number, endMonth: string): string[] {
  return Array.from({ length: n }, (_, i) => addMonths(endMonth, i - (n - 1)));
}
