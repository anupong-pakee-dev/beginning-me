import type { Entry, EntryType } from '../api';
import { addMonths, formatDate, formatMonthTitle, daysInMonth, type Locale } from '../format';

/** What goes into an exported file, before it becomes an image, a PDF or a workbook. */
export interface ExportOptions {
  /** Inclusive ISO dates (CE). */
  from: string;
  to: string;
  type: 'all' | EntryType;
  /** false leaves entry names out: dates and amounts only. */
  withNames: boolean;
  /** Only the totals at the top, without the list of entries. */
  summaryOnly: boolean;
  /** One total for the whole span, or a total and balance for each month in it. */
  totals: 'all' | 'monthly';
}

export interface ReportLabels {
  title: string;
  date: string;
  name: string;
  income: string;
  expense: string;
  balance: string;
  total: string;
  month: string;
  /** Heads the period column when a summary covers one span. */
  period: string;
  monthly: string;
  baht: string;
  app: string;
  /** e.g. '12 entries' */
  count: string;
}

export interface ReportRow {
  date: string;
  /** null when names are left out. */
  name: string | null;
  income: number | null;
  expense: number | null;
}

/** One month of the span; its totals only count days inside the span. */
export interface ReportMonth {
  /** 'ธันวาคม 2569', or the days covered when the span cuts the month short. */
  label: string;
  rows: ReportRow[];
  income: number;
  expense: number;
}

export interface Report {
  labels: ReportLabels;
  locale: Locale;
  period: string;
  withNames: boolean;
  summaryOnly: boolean;
  /** Amount columns to show, in order. */
  amounts: EntryType[];
  rows: ReportRow[];
  /** Every month of the span, empty ones included; null when there is one total for everything. */
  months: ReportMonth[] | null;
  income: number;
  expense: number;
  fileName: string;
}

export const MAX_RANGE_DAYS = 366;

export const monthBounds = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return { from: `${month}-01`, to: `${month}-${String(daysInMonth(y, m)).padStart(2, '0')}` };
};

export const rangeDays = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

function wholeMonth(from: string, to: string): string | null {
  const month = from.slice(0, 7);
  const b = monthBounds(month);
  return b.from === from && b.to === to ? month : null;
}

export const spansMonths = (from: string, to: string) => from.slice(0, 7) < to.slice(0, 7);

export function formatPeriod(from: string, to: string, locale: Locale) {
  const month = wholeMonth(from, to);
  if (month) return formatMonthTitle(month, locale);
  return from === to ? formatDate(from, locale) : `${formatDate(from, locale)} – ${formatDate(to, locale)}`;
}

/** `entries` as the API returns them (newest first); the report reads oldest first, like a ledger. */
export function buildReport(entries: Entry[], o: ExportOptions, labels: ReportLabels, locale: Locale): Report {
  const picked = entries.filter((e) => o.type === 'all' || e.type === o.type).reverse();
  const rows: ReportRow[] = picked.map((e) => ({
    date: e.occurredOn,
    name: o.withNames ? e.name : null,
    income: e.type === 'income' ? e.amount : null,
    expense: e.type === 'expense' ? e.amount : null,
  }));
  const sums = (list: ReportRow[]) => ({
    income: list.reduce((n, x) => n + (x.income ?? 0), 0),
    expense: list.reduce((n, x) => n + (x.expense ?? 0), 0),
  });
  let months: ReportMonth[] | null = null;
  if (o.totals === 'monthly' && spansMonths(o.from, o.to)) {
    months = [];
    for (let m = o.from.slice(0, 7); m <= o.to.slice(0, 7); m = addMonths(m, 1)) {
      const b = monthBounds(m);
      const inMonth = rows.filter((x) => x.date.startsWith(m));
      months.push({ label: formatPeriod(b.from < o.from ? o.from : b.from, b.to > o.to ? o.to : b.to, locale), rows: inMonth, ...sums(inMonth) });
    }
  }
  const period = wholeMonth(o.from, o.to) ?? (o.from === o.to ? o.from : `${o.from}_${o.to}`);
  return {
    labels,
    locale,
    period: formatPeriod(o.from, o.to, locale),
    withNames: o.withNames,
    summaryOnly: o.summaryOnly,
    amounts: o.type === 'all' ? ['income', 'expense'] : [o.type],
    rows,
    months,
    ...sums(rows),
    fileName: `budget-${period}${o.type === 'all' ? '' : `-${o.type}`}${months ? '-monthly' : ''}${o.summaryOnly ? '-summary' : ''}`,
  };
}
