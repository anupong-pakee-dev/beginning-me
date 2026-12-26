import { describe, expect, it } from 'vitest';
import type { Entry } from '../api';
import { pagesToPdf } from './pdf';
import { buildReport, formatPeriod, monthBounds, rangeDays, type ExportOptions, type ReportLabels } from './report';
import { excelDate, reportToXlsx } from './xlsx';

const labels: ReportLabels = { title: 'รายรับ-รายจ่าย', date: 'วันที่', name: 'ชื่อรายการ', income: 'รายรับ', expense: 'รายจ่าย', balance: 'คงเหลือ', total: 'รวม', month: 'เดือน', period: 'ช่วงเวลา', monthly: 'สรุปรายเดือน', baht: 'บาท', app: 'app', count: '3 รายการ' };
const entry = (type: Entry['type'], name: string, amount: number, occurredOn: string): Entry => ({ id: name, type, name, amount, occurredOn, noteId: null, position: null });
// Newest first, as the API returns them.
const entries = [entry('expense', '=1+1 <b>&"', 120_050, '2026-12-03'), entry('expense', 'ค่าเช่า', 500_000, '2026-12-02'), entry('income', 'เงินเดือน', 3_500_000, '2026-12-01')];
const month: ExportOptions = { ...monthBounds('2026-12'), type: 'all', withNames: true, summaryOnly: false, totals: 'all' };
const build = (o: Partial<ExportOptions> = {}) => buildReport(entries, { ...month, ...o }, labels, 'th');
const text = (b: Uint8Array) => new TextDecoder('utf-8').decode(b);

describe('export report', () => {
  it('reads oldest first, with totals', () => {
    const r = build();
    expect(r.rows.map((x) => x.name)).toEqual(['เงินเดือน', 'ค่าเช่า', '=1+1 <b>&"']);
    expect([r.income, r.expense]).toEqual([3_500_000, 620_050]);
    expect(r.fileName).toBe('budget-2026-12');
  });

  it('keeps one type only when asked', () => {
    const r = build({ type: 'expense' });
    expect(r.rows).toHaveLength(2);
    expect(r.amounts).toEqual(['expense']);
    expect(r.income).toBe(0);
    expect(r.fileName).toBe('budget-2026-12-expense');
  });

  it('names the period in the era of the language', () => {
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(formatPeriod('2026-12-01', '2026-12-31', 'th')).toBe('ธันวาคม 2569');
    expect(formatPeriod('2026-12-01', '2026-12-15', 'en')).toBe('1 Dec 2026 – 15 Dec 2026');
    expect(build({ from: '2026-12-01', to: '2026-12-15' }).fileName).toBe('budget-2026-12-01_2026-12-15');
    expect(rangeDays('2026-12-01', '2026-12-01')).toBe(1);
    expect(rangeDays('2026-12-02', '2026-12-01')).toBe(0);
  });
});

describe('monthly totals', () => {
  const spread = [entry('expense', 'ค่าไฟ', 90_000, '2027-02-10'), entry('expense', 'ค่าเช่า', 500_000, '2026-12-20'), entry('income', 'โบนัส', 300_000, '2026-12-16')];
  const monthly = (o: Partial<ExportOptions> = {}) => buildReport(spread, { ...month, from: '2026-12-15', to: '2027-02-28', totals: 'monthly', ...o }, labels, 'th');

  it('gives each month its own balance, empty and part months included', () => {
    const r = monthly();
    expect(r.months!.map((m) => [m.label, m.rows.length, m.income - m.expense])).toEqual([
      ['15 ธ.ค. 2569 – 31 ธ.ค. 2569', 2, -200_000],
      ['มกราคม 2570', 0, 0],
      ['กุมภาพันธ์ 2570', 1, -90_000],
    ]);
    expect(r.fileName).toBe('budget-2026-12-15_2027-02-28-monthly');
  });

  it('is the same as one total within a single month, or when not asked for', () => {
    expect(build({ totals: 'monthly' }).months).toBeNull();
    expect(build({ totals: 'monthly' }).fileName).toBe('budget-2026-12');
    expect(monthly({ totals: 'all' }).months).toBeNull();
  });

  it('puts totals under each month and a summary on a second sheet', () => {
    const x = text(reportToXlsx(monthly()));
    expect(x).toContain('<f>SUM(D6:D7)</f><v>5000</v>'); // December
    expect(x).toContain('<f>C8-D8</f><v>-2000</v>');
    expect(x).toContain('<f>SUM(D12:D12)</f><v>900</v>'); // February
    expect(x).toContain("<f>'รายรับ-รายจ่าย'!D13</f><v>900</v>");
    expect(x).toContain('sheetId="2"');
    expect(x).not.toContain('<autoFilter');
    expect(x).not.toContain('<v>5900</v>'); // no total across months
  });
});

describe('export files', () => {
  it('writes real dates and numbers, and names as plain text', () => {
    expect(excelDate('2026-12-01')).toBe(46357);
    const x = text(reportToXlsx(build()));
    expect(x).toContain('<v>46357</v>');
    expect(x).toContain('<v>1200.5</v>');
    expect(x).toContain('=1+1 &lt;b&gt;&amp;&quot;</t>');
    expect(x).toContain('<f>SUM(C5:C7)</f><v>35000</v>');
    expect(x).toContain('<f>C8-D8</f><v>28799.5</v>');
  });

  it('leaves no trace of the names when exporting amounts only', () => {
    const x = text(reportToXlsx(build({ withNames: false })));
    for (const secret of ['เงินเดือน', 'ค่าเช่า', 'ชื่อรายการ']) expect(x).not.toContain(secret);
    expect(x).toContain('<f>SUM(B5:B7)</f>');
  });

  it('writes only the totals when asked for the summary', () => {
    const one = build({ withNames: false, summaryOnly: true });
    expect(one.fileName).toBe('budget-2026-12-summary');
    const x = text(reportToXlsx(one));
    expect(x).toContain('<v>35000</v>');
    expect(x).toContain('<f>B5-C5</f><v>28799.5</v>');
    for (const gone of ['เงินเดือน', 'ค่าเช่า', '<v>46357</v>', '<v>1200.5</v>', 'sheetId="2"', 'SUM(']) expect(x).not.toContain(gone);

    const two = build({ withNames: false, summaryOnly: true, totals: 'monthly', to: '2027-01-31' });
    expect(two.fileName).toBe('budget-2026-12-01_2027-01-31-monthly-summary');
    const y = text(reportToXlsx(two));
    expect(y).toContain('มกราคม 2570');
    expect(y).toContain('<f>B5-C5</f><v>28799.5</v>');
    // No formula may point at the list, which isn't in this file.
    for (const gone of ["'!", 'sheetId="2"', '<v>1200.5</v>']) expect(y).not.toContain(gone);
  });

  it('points every PDF object to the right byte', () => {
    const jpeg = { data: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9), width: 10, height: 20 };
    const pdf = new TextDecoder('latin1').decode(pagesToPdf([jpeg, jpeg], 'งบ'));
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
    const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(9);
    offsets.forEach((o, i) => expect(pdf.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
});
