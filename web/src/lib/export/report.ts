import type { Entry, EntryType } from '../api';
import { formatDate, formatMonthTitle, daysInMonth, type Locale } from '../format';

/** What goes into an exported file, before it becomes an image, a PDF or a workbook. */
export interface ExportOptions {
  /** Inclusive ISO dates (CE). */
  from: string;
  to: string;
  type: 'all' | EntryType;
  /** false leaves entry names out: dates and amounts only. */
  withNames: boolean;
}

export interface ReportLabels {
  title: string;
  date: string;
  name: string;
  income: string;
  expense: string;
  balance: string;
  total: string;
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

export interface Report {
  labels: ReportLabels;
  locale: Locale;
  period: string;
  withNames: boolean;
  /** Amount columns to show, in order. */
  amounts: EntryType[];
  rows: ReportRow[];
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

export function formatPeriod(from: string, to: string, locale: Locale) {
  const month = wholeMonth(from, to);
  if (month) return formatMonthTitle(month, locale);
  return from === to ? formatDate(from, locale) : `${formatDate(from, locale)} – ${formatDate(to, locale)}`;
}

/** `entries` as the API returns them (newest first); the report reads oldest first, like a ledger. */
export function buildReport(entries: Entry[], o: ExportOptions, labels: ReportLabels, locale: Locale): Report {
  const picked = entries.filter((e) => o.type === 'all' || e.type === o.type).reverse();
  const sum = (t: EntryType) => picked.reduce((n, e) => (e.type === t ? n + e.amount : n), 0);
  const period = wholeMonth(o.from, o.to) ?? (o.from === o.to ? o.from : `${o.from}_${o.to}`);
  return {
    labels,
    locale,
    period: formatPeriod(o.from, o.to, locale),
    withNames: o.withNames,
    amounts: o.type === 'all' ? ['income', 'expense'] : [o.type],
    rows: picked.map((e) => ({
      date: e.occurredOn,
      name: o.withNames ? e.name : null,
      income: e.type === 'income' ? e.amount : null,
      expense: e.type === 'expense' ? e.amount : null,
    })),
    income: sum('income'),
    expense: sum('expense'),
    fileName: `budget-${period}${o.type === 'all' ? '' : `-${o.type}`}`,
  };
}
