import { describe, expect, it } from 'vitest';
import type { Entry } from './api';
import { amountOf, frequentEntries, groupByDay, perDayLeft, pressPad, type PadKey } from './quick';

let n = 0;
const entry = (occurredOn: string, name: string, amount: number, type: Entry['type'] = 'expense'): Entry => ({
  id: `e${++n}`, type, name, amount, occurredOn, noteId: null, position: null,
});

describe('groupByDay', () => {
  it('puts the newest day first and keeps the order inside a day', () => {
    const days = groupByDay([entry('2026-12-01', 'a', 100), entry('2026-12-24', 'b', 200), entry('2026-12-01', 'c', 300, 'income'), entry('2026-12-24', 'd', 50)]);
    expect(days.map((d) => d.date)).toEqual(['2026-12-24', '2026-12-01']);
    expect(days[0].entries.map((e) => e.name)).toEqual(['b', 'd']);
    expect(days.map((d) => [d.expense, d.income])).toEqual([[250, 0], [100, 300]]);
  });
});

describe('frequentEntries', () => {
  it('lists repeated names per type with the latest amount', () => {
    const list = [
      entry('2026-12-03', 'Coffee', 6000), entry('2026-12-02', 'Lunch', 5000), entry('2026-12-02', 'coffee ', 5500),
      entry('2026-12-01', 'Lunch', 4000), entry('2026-12-01', 'Coffee', 5500), entry('2026-12-01', 'Once', 100),
      entry('2026-12-01', 'Pay', 100, 'income'), entry('2026-11-01', 'Pay', 90, 'income'),
    ];
    expect(frequentEntries(list)).toEqual([
      { type: 'expense', name: 'Coffee', amount: 6000 },
      { type: 'expense', name: 'Lunch', amount: 5000 },
      { type: 'income', name: 'Pay', amount: 100 },
    ]);
    expect(frequentEntries(list, 1)).toHaveLength(2);
  });
});

describe('perDayLeft', () => {
  it('counts today and rounds down to whole baht', () => {
    expect(perDayLeft(100_000, '2026-12-26')).toEqual({ amount: 16_600, days: 6 });
    expect(perDayLeft(5_050, '2026-12-31')).toEqual({ amount: 5_000, days: 1 });
    expect(perDayLeft(0, '2026-12-26')).toBeNull();
    expect(perDayLeft(-100, '2026-12-26')).toBeNull();
  });
});

describe('amountOf', () => {
  it('takes a figure or a sum', () => {
    expect(amountOf('1,200.50')).toBe(120_050);
    expect(amountOf('120+45')).toBe(16_500);
    expect(amountOf('100+')).toBe(10_000);
    expect(amountOf('10-20')).toBeNull();
    expect(amountOf('1.234')).toBeNull();
    expect(amountOf('-5')).toBeNull();
    expect(amountOf('abc')).toBeNull();
    expect(amountOf('')).toBeNull();
  });
});

describe('pressPad', () => {
  const type = (...keys: PadKey[]) => keys.reduce(pressPad, '');
  it('builds an amount', () => {
    expect(type('1', '00', '.', '5')).toBe('100.5');
    expect(type('.', '5', '0', '9')).toBe('0.50');
    expect(type('0', '7')).toBe('7');
    expect(type('00')).toBe('0');
    expect(type('+', '1', '+', '-', '2', 'del', 'del')).toBe('1');
    expect(type('1', '2', '0', '+', '4', '5', '=')).toBe('165');
    expect(type(...('1234567890'.split('') as PadKey[]))).toBe('123456789');
  });
});
