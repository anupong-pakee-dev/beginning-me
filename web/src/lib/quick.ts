import type { Entry, EntryType } from './api';
import { evaluate, resultToInput, toOp } from './calc';
import { daysInMonth, parseAmount } from './format';

/** What the home page and the entry form need to make noting something quick. */

export interface DayGroup {
  date: string;
  entries: Entry[];
  /** Spent and received that day (satang). */
  expense: number;
  income: number;
}

/** Newest day first; inside a day the list keeps the order it came in (by hand or newest first). */
export function groupByDay(entries: readonly Entry[]): DayGroup[] {
  const days = new Map<string, DayGroup>();
  for (const e of entries) {
    const day = days.get(e.occurredOn) ?? { date: e.occurredOn, entries: [], expense: 0, income: 0 };
    day.entries.push(e);
    day[e.type] += e.amount;
    days.set(e.occurredOn, day);
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

export interface Frequent {
  type: EntryType;
  name: string;
  /** The amount last noted under this name. */
  amount: number;
}

/** Names noted at least twice, most used first, each with its latest amount. `entries` is newest first. */
export function frequentEntries(entries: readonly Entry[], perType = 6): Frequent[] {
  const seen = new Map<string, Frequent & { count: number }>();
  for (const e of entries) {
    const key = `${e.type}:${e.name.trim().toLowerCase()}`;
    const f = seen.get(key);
    if (f) f.count++;
    else seen.set(key, { type: e.type, name: e.name.trim(), amount: e.amount, count: 1 });
  }
  const often = [...seen.values()].filter((f) => f.count > 1).sort((a, b) => b.count - a.count);
  return (['expense', 'income'] as const).flatMap((type) =>
    often.filter((f) => f.type === type).slice(0, perType).map(({ name, amount }) => ({ type, name, amount })),
  );
}

/** What is left, spread over the days to the end of the month (today counts), in whole baht. */
export function perDayLeft(balance: number, today: string): { amount: number; days: number } | null {
  const [y, m, d] = today.split('-').map(Number);
  const days = daysInMonth(y, m) - d + 1;
  const amount = Math.floor(balance / days / 100) * 100;
  return amount > 0 ? { amount, days } : null;
}

/** An amount field's text in satang: a plain figure, or a sum such as '120+45'. */
export function amountOf(text: string): number | null {
  const plain = parseAmount(text);
  if (plain !== null) return plain;
  if (![...text.normalize('NFKC').trim().slice(1)].some((ch) => toOp(ch))) return null;
  const result = evaluate(text);
  return result === null ? null : parseAmount(resultToInput(result));
}

export type PadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | '.' | '+' | '-' | '=' | 'del';

/** The amount after a press on the phone keypad: at most 9 digits and 2 decimals per figure. */
export function pressPad(text: string, key: PadKey): string {
  const s = text.normalize('NFKC').replace(/[,\s฿]/g, '');
  if (key === 'del') return s.slice(0, -1);
  if (key === '=') {
    const satang = amountOf(s);
    return satang === null ? s : resultToInput(satang / 100);
  }
  if (key === '00') return pressPad(pressPad(s, '0'), '0');
  if (key === '+' || key === '-') return !s ? s : toOp(s.slice(-1)) ? s.slice(0, -1) + key : s + key;
  const part = s.split(/[+\-−×÷*/]/).pop() ?? '';
  if (key === '.') return part.includes('.') ? s : s + (part ? '.' : '0.');
  if (/\.\d\d$/.test(part) || (!part.includes('.') && part.length >= 9)) return s;
  return part === '0' ? s.slice(0, -1) + key : s + key;
}
