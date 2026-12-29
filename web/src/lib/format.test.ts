import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  amountToInput,
  currentMonth,
  detectLocale,
  displayYear,
  dayOption,
  formatDate,
  formatDay,
  formatMoney,
  formatMonthAxis,
  formatMonthTitle,
  monthName,
  parseAmount,
  toCeYear,
  todayIso,
  dayInMonth,
  yearOption,
} from './format';

describe('dates by language', () => {
  it('Thai shows Buddhist era, English shows CE', () => {
    expect(formatMonthTitle('2026-12', 'th')).toBe('ธันวาคม 2569');
    expect(formatMonthTitle('2026-12', 'en')).toBe('December 2026');
    expect(formatDate('2026-12-02', 'th')).toBe('2 ธ.ค. 2569');
    expect(formatDate('2026-12-02', 'en')).toBe('2 Dec 2026');
    expect(formatMonthAxis('2026-12', 'th')).toBe('ธ.ค. 69');
    expect(formatMonthAxis('2026-12', 'en')).toBe('Dec 26');
  });

  it('Japanese shows CE years in year-month-day order', () => {
    expect(formatMonthTitle('2026-12', 'ja')).toBe('2026年12月');
    expect(formatDate('2026-12-02', 'ja')).toBe('2026年12月2日');
    expect(formatDay('2026-12-24', 'ja')).toBe('12月24日(木)');
    expect(formatMonthAxis('2026-12', 'ja')).toBe('26年12月');
    expect([yearOption(2026, 'ja'), monthName(11, 'ja'), dayOption(2, 'ja')]).toEqual(['2026年', '12月', '2日']);
    expect([yearOption(2026, 'th'), dayOption(2, 'en')]).toEqual(['2569', '2']);
    expect(formatMoney(123450, 'ja')).toBe('฿1,234.50');
  });

  it('the date never shifts across time zones (1st and last day)', () => {
    expect(formatDate('2026-12-01', 'en')).toBe('1 Dec 2026');
    expect(formatDate('2026-11-30', 'en')).toBe('30 Nov 2026');
  });

  it('picker year converts BE ↔ CE', () => {
    expect(displayYear(2026, 'th')).toBe(2569);
    expect(displayYear(2026, 'en')).toBe(2026);
    expect(toCeYear(2569, 'th')).toBe(2026);
    expect(toCeYear(2026, 'en')).toBe(2026);
    expect(toCeYear(displayYear(1999, 'th'), 'th')).toBe(1999);
  });

  it('today/month follow Bangkok time', () => {
    expect(todayIso(new Date('2026-11-30T16:59:00Z'))).toBe('2026-11-30');
    expect(todayIso(new Date('2026-11-30T17:01:00Z'))).toBe('2026-12-01');
    expect(currentMonth(new Date('2026-12-31T17:00:00Z'))).toBe('2027-01');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });

  it('detects language and falls back to Thai', () => {
    expect(detectLocale(['en-US'])).toBe('en');
    expect(detectLocale(['ja-JP', 'en'])).toBe('ja');
    expect(detectLocale(['fr-FR', 'de'])).toBe('th');
  });
});

describe('money', () => {
  it('formats satang as baht', () => {
    expect(formatMoney(123450, 'th')).toBe('฿1,234.50');
    expect(formatMoney(123450, 'en')).toBe('฿1,234.50');
    expect(formatMoney(-150, 'en')).toBe('-฿1.50');
  });

  it('parses user input to satang without float errors', () => {
    expect(parseAmount('1234.5')).toBe(123450);
    expect(parseAmount('1,234.50')).toBe(123450);
    expect(parseAmount('0.29')).toBe(29);
    expect(parseAmount('150')).toBe(15000);
    expect(parseAmount('１，２３４．５')).toBe(123450); // full-width, from a Japanese keyboard
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('1.234')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('1000000000')).toBeNull();
    expect(amountToInput(123450)).toBe('1234.50');
    expect(amountToInput(5)).toBe('0.05');
  });
});

describe('addDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('dayInMonth', () => {
  it('keeps the day, up to the end of a shorter month', () => {
    expect(dayInMonth('2026-12-25', '2027-01')).toBe('2027-01-25');
    expect(dayInMonth('2027-01-31', '2027-02')).toBe('2027-02-28');
    expect(dayInMonth('2028-01-31', '2028-02')).toBe('2028-02-29');
  });
});
