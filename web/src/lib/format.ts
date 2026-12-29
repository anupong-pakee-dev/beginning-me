/**
 * Display formatting. Data is always CE ('YYYY-MM-DD', 'YYYY-MM') and satang;
 * Buddhist-era years appear only here, at display time.
 */
export type Locale = 'th' | 'en' | 'ja';
export const LOCALES: Locale[] = ['th', 'en', 'ja'];
export const isLocale = (v: unknown): v is Locale => LOCALES.includes(v as Locale);
export const BE_OFFSET = 543;

const dateLocale: Record<Locale, string> = { th: 'th-TH-u-ca-buddhist', en: 'en-GB', ja: 'ja-JP' };
export const numberLocale: Record<Locale, string> = { th: 'th-TH', en: 'en-US', ja: 'ja-JP' };

/** Calendar dates are formatted in UTC so the day never shifts. */
function utcDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d ?? 1));
}

function fmt(locale: Locale, opts: Intl.DateTimeFormatOptions, iso: string) {
  return new Intl.DateTimeFormat(dateLocale[locale], { ...opts, timeZone: 'UTC' }).format(utcDate(iso));
}

/** '2 ธ.ค. 2569' | '2 Dec 2026' | '2026年12月2日' */
export const formatDate = (iso: string, locale: Locale) =>
  fmt(locale, { day: 'numeric', month: 'short', year: 'numeric' }, iso);

/** 'พฤ. 24 ธ.ค.' | 'Thu, 24 Dec' | '12月24日(木)': a day inside a month that is already named. */
export const formatDay = (iso: string, locale: Locale) => fmt(locale, { weekday: 'short', day: 'numeric', month: 'short' }, iso);

/** 'ธันวาคม 2569' | 'December 2026' | '2026年12月' */
export const formatMonthTitle = (month: string, locale: Locale) => fmt(locale, { month: 'long', year: 'numeric' }, month);

/** 'ธ.ค. 69' | 'Dec 26' | '26年12月' */
export const formatMonthAxis = (month: string, locale: Locale) => fmt(locale, { month: 'short', year: '2-digit' }, month);

/** Month name only, for pickers: 'ธันวาคม' | 'December' | '12月' */
export const monthName = (monthIndex: number, locale: Locale) =>
  new Intl.DateTimeFormat(dateLocale[locale], { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2026, monthIndex, 1)),
  );

/** CE year → the year the user sees (BE in Thai). */
export const displayYear = (ceYear: number, locale: Locale) => (locale === 'th' ? ceYear + BE_OFFSET : ceYear);
/** Day and year as date pickers list them; Japanese carries the unit, like its month names. */
export const dayOption = (day: number, locale: Locale) => (locale === 'ja' ? `${day}日` : String(day));
export const yearOption = (ceYear: number, locale: Locale) => `${displayYear(ceYear, locale)}${locale === 'ja' ? '年' : ''}`;
/** Japanese dates read year → month → day. */
export const yearFirst = (locale: Locale) => locale === 'ja';
/** Year the user typed/picked → CE, before anything is sent to the server. */
export const toCeYear = (shownYear: number, locale: Locale) => (locale === 'th' ? shownYear - BE_OFFSET : shownYear);

/** '฿1,234.50' in every language. */
export function formatMoney(satang: number, locale: Locale): string {
  return new Intl.NumberFormat(numberLocale[locale], {
    style: 'currency',
    currency: 'THB',
    currencyDisplay: 'narrowSymbol',
  }).format(satang / 100);
}

/** Like formatMoney, but whole baht without decimals: '฿65', '฿65.50'. For chips and buttons. */
export function formatMoneyShort(satang: number, locale: Locale): string {
  const s = formatMoney(satang, locale);
  return satang % 100 === 0 ? s.replace(/\.00$/, '') : s;
}

export const AMOUNT_MAX_SATANG = 99_999_999_999;

/**
 * '1,234.5' → 123450. Accepts thousands separators and up to 2 decimals.
 * Full-width digits from a Japanese keyboard ('１，２３４') count too.
 * Works on the string, never floats, so 0.1 + 0.2 issues cannot occur.
 */
export function parseAmount(input: string): number | null {
  const clean = input.normalize('NFKC').replace(/[,\s฿]/g, '');
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(clean);
  if (!m) return null;
  const satang = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(satang) || satang <= 0 || satang > AMOUNT_MAX_SATANG) return null;
  return satang;
}

/** 123450 → '1234.50' for editing. */
export const amountToInput = (satang: number) => `${Math.floor(satang / 100)}.${String(satang % 100).padStart(2, '0')}`;

// ── calendar helpers (Asia/Bangkok) ─────────────────────

const bkk = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const todayIso = (now = new Date()) => bkk.format(now);
export const currentMonth = (now = new Date()) => todayIso(now).slice(0, 7);

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** '2026-12-01', -1 → '2026-11-30' (pure calendar math, no time zones). */
export function addDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** Same day in another month; the 31st becomes the last day of a shorter one. Mirrors the server's copy. */
export function dayInMonth(iso: string, month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(Math.min(Number(iso.slice(8)), daysInMonth(y, m))).padStart(2, '0')}`;
}

export const daysInMonth = (year: number, month1: number) => new Date(Date.UTC(year, month1, 0)).getUTCDate();

export function detectLocale(languages: readonly string[] = navigator.languages ?? [navigator.language]): Locale {
  for (const l of languages) {
    const base = l.toLowerCase().split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'th';
}
