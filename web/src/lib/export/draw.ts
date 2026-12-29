import { formatDate, formatMoney, todayIso } from '../format';
import type { Report, ReportRow } from './report';

// Draws the report as pages on a canvas; used for the image, the PDF pages and the preview.
// Always in the light colours, so it prints well whatever theme the app is in.

const W = 794; // A4 at 96 dpi
const A4_H = 1123;
/** Tallest single picture: at 2× it stays inside what phone browsers can hold in a canvas. */
const IMAGE_H = 3800;
const M = 44;
const LINE = 21;
const PAD = 7;
const FOOT = 48;
const AMOUNT_W = 160;
const FONT_JA = "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Noto Sans JP', 'Meiryo', ";
const FONT = "'IBM Plex Sans Thai', 'Noto Sans Thai', 'Leelawadee UI', 'Sarabun', system-ui, -apple-system, 'Segoe UI', sans-serif";
const C = { ink: '#2a1720', muted: '#765c69', accent: '#be185d', line: '#f2dde6', zebra: '#fff7fa', head: '#fcd5e4', total: '#fdf0f5', income: '#1d4ed8', expense: '#c2410c', neg: '#b91c1c' };

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  if (ctx.measureText(text).width <= width) return [text];
  // Thai has no spaces between words, so ask the browser where they end.
  const cut = (s: string, granularity: 'word' | 'grapheme') => [...new Intl.Segmenter(undefined, { granularity }).segment(s)].map((x) => x.segment);
  const lines: string[] = [];
  let line = '';
  const add = (piece: string) => {
    if (line && ctx.measureText((line + piece).trimEnd()).width > width) {
      lines.push(line.trimEnd());
      line = piece.trimStart();
    } else line += piece;
  };
  for (const word of cut(text, 'word')) {
    if (ctx.measureText(word).width > width) cut(word, 'grapheme').forEach(add);
    else add(word);
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

type Item =
  | { kind: 'month'; label: string; h: number }
  | { kind: 'row'; row: ReportRow; lines: string[]; zebra: boolean; h: number }
  | { kind: 'totals'; /** Month they belong to, readable even when it started on the page before. */ label: string; income: number; expense: number; h: number };

/** Lays the report out into pages. `draw(i, scale)` renders one of them. */
export function layoutReport(r: Report, kind: 'image' | 'a4') {
  const font = (size: number, weight = 400) => `${weight} ${size}px ${r.locale === 'ja' ? FONT_JA : ''}${FONT}`;
  const DATE_W = r.locale === 'ja' ? 150 : 120; // '2026年12月31日' is wider
  const maxH = kind === 'a4' ? A4_H : IMAGE_H;
  const measure = document.createElement('canvas').getContext('2d')!;
  const nameW = W - 2 * M - DATE_W - AMOUNT_W * r.amounts.length - 12;
  measure.font = font(15);

  // Monthly totals open with a table of the months; otherwise three cards do.
  const SUMMARY_ROW = 30;
  const FIRST_TOP = r.months ? 112 + 36 + r.months.length * SUMMARY_ROW + 26 : 214;
  const NEXT_TOP = 76;
  const HEAD_H = r.summaryOnly ? 0 : 36;
  const MONTH_H = 42;
  const totalsH = r.amounts.length === 2 ? 76 : 40;

  const items: Item[] = [];
  const addRows = (rows: ReportRow[], sums: { income: number; expense: number }, label = '') => {
    rows.forEach((row, i) => {
      const lines = row.name === null ? [] : wrap(measure, row.name, nameW);
      items.push({ kind: 'row', row, lines, zebra: i % 2 === 1, h: Math.max(1, lines.length) * LINE + 2 * PAD });
    });
    items.push({ kind: 'totals', label: label && ` · ${label}`, income: sums.income, expense: sums.expense, h: totalsH });
  };
  if (r.summaryOnly) {
    // Nothing below the summary.
  } else if (r.months) {
    for (const m of r.months) {
      if (!m.rows.length) continue; // still listed, with zeros, in the table of months
      items.push({ kind: 'month', label: m.label, h: MONTH_H });
      addRows(m.rows, m, m.label);
    }
  } else addRows(r.rows, r);

  const pages: Item[][] = [[]];
  let y = FIRST_TOP + HEAD_H;
  items.forEach((item, i) => {
    // Totals stay with the last row and a month's name with its first row, so neither ends up alone.
    let need = item.h;
    for (let k = i; items[k + 1] && (items[k].kind === 'month' || items[k + 1].kind === 'totals'); k++) need += items[k + 1].h;
    const glued = item.kind === 'totals' || items[i - 1]?.kind === 'month';
    if (!glued && y + need > maxH - FOOT && pages[pages.length - 1].length) {
      pages.push([]);
      y = NEXT_TOP + HEAD_H;
    }
    pages[pages.length - 1].push(item);
    y += item.h;
  });

  const heightOf = (i: number) =>
    kind === 'a4' ? A4_H : (i ? NEXT_TOP : FIRST_TOP) + HEAD_H + pages[i].reduce((s, x) => s + x.h, 0) + FOOT;

  function draw(index: number, scale: number, canvas = document.createElement('canvas')) {
    const H = heightOf(index);
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.textBaseline = 'middle';
    const right = W - M;
    const text = (s: string, x: number, ty: number, f: string, color: string, align: CanvasTextAlign = 'left', max?: number) => {
      ctx.font = f;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(s, x, ty, max);
    };
    const box = (x: number, by: number, w: number, h: number, color: string, radius = 0) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, by, w, h, radius);
      ctx.fill();
    };
    const plain = (satang: number) => formatMoney(satang, r.locale).replace('฿', '');

    const drawCards = () => {
      const cards: [string, number, string][] = r.amounts.map((a) => [r.labels[a], r[a], C[a]]);
      const balance = r.income - r.expense;
      if (cards.length === 2) cards.push([r.labels.balance, balance, balance < 0 ? C.neg : C.ink]);
      const cw = (W - 2 * M - 24) / 3;
      cards.forEach(([label, value, color], i) => {
        const x = M + i * (cw + 12);
        box(x, 112, cw, 78, C.total, 12);
        text(label, x + 16, 134, font(14, 600), C.muted);
        text(`${value < 0 ? '▼ ' : ''}${formatMoney(value, r.locale)}`, x + 16, 165, font(21, 700), color, 'left', cw - 32);
      });
    };
    const drawMonths = (from: number) => {
      const both = r.amounts.length === 2;
      const colX = (k: number) => right - 12 - AMOUNT_W * (r.amounts.length + (both ? 1 : 0) - 1 - k);
      box(M, from, W - 2 * M, 36 + r.months!.length * SUMMARY_ROW, C.total, 10);
      const head = (s: string, k: number) => text(s, colX(k), from + 19, font(14, 600), C.muted, 'right');
      text(r.labels.monthly, M + 12, from + 19, font(14, 700), C.ink);
      r.amounts.forEach((a, k) => head(r.labels[a], k));
      if (both) head(r.labels.balance, 2);
      r.months!.forEach((m, i) => {
        const my = from + 36 + i * SUMMARY_ROW;
        box(M + 12, my, W - 2 * M - 24, 1, C.head);
        const ty = my + SUMMARY_ROW / 2;
        text(m.label, M + 12, ty, font(14), C.ink, 'left', colX(0) - AMOUNT_W + 14 - M);
        r.amounts.forEach((a, k) => text(plain(m[a]), colX(k), ty, font(14, 600), C[a], 'right', AMOUNT_W - 14));
        const balance = m.income - m.expense;
        if (both) text(`${balance < 0 ? '▼ ' : ''}${plain(balance)}`, colX(2), ty, font(15, 700), balance < 0 ? C.neg : C.ink, 'right', AMOUNT_W - 14);
      });
    };

    box(0, 0, W, H, '#ffffff');
    box(0, 0, W, 8, C.head);
    let top = NEXT_TOP;
    if (index === 0) {
      top = FIRST_TOP;
      // Small sakura blossom beside the title.
      ctx.fillStyle = '#f7a6c4';
      for (let k = 0; k < 5; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.ellipse(M + 15 + Math.cos(a) * 9, 50 + Math.sin(a) * 9, 9, 6.5, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = C.accent;
      ctx.beginPath();
      ctx.arc(M + 15, 50, 3.5, 0, Math.PI * 2);
      ctx.fill();
      text(r.labels.title, M + 42, 50, font(25, 700), C.accent);
      text(`${r.period} · ${r.labels.count}`, M, 88, font(16), C.muted);

      if (r.months) drawMonths(112);
      else drawCards();
    } else {
      text(`${r.labels.title} · ${r.period}`, M, 46, font(15, 600), C.muted, 'left', W - 2 * M);
    }

    const amountX = (k: number) => right - 12 - AMOUNT_W * (r.amounts.length - 1 - k);
    if (!r.summaryOnly) {
      box(M, top, W - 2 * M, HEAD_H, C.head, 8);
      const headY = top + HEAD_H / 2;
      text(r.labels.date, M + 12, headY, font(14, 700), C.ink);
      if (r.withNames) text(r.labels.name, M + DATE_W, headY, font(14, 700), C.ink);
      r.amounts.forEach((a, k) => text(`${r.labels[a]} (${r.labels.baht})`, amountX(k), headY, font(14, 700), C.ink, 'right'));
    }

    let at = top + HEAD_H;
    for (const item of pages[index]) {
      if (item.kind === 'month') {
        text(item.label, M + 12, at + item.h / 2 + 3, font(16, 700), C.accent);
        box(M, at + item.h - 1, W - 2 * M, 1, C.head);
      } else if (item.kind === 'row') {
        const { row: x, lines, h } = item;
        if (item.zebra) box(M, at, W - 2 * M, h, C.zebra);
        box(M, at + h - 1, W - 2 * M, 1, C.line);
        const ty = at + PAD + LINE / 2;
        text(formatDate(x.date, r.locale), M + 12, ty, font(15), C.muted);
        lines.forEach((l, k) => text(l, M + DATE_W, ty + k * LINE, font(15), C.ink));
        r.amounts.forEach((a, k) => {
          const v = x[a];
          if (v !== null) text(plain(v), amountX(k), ty, font(15, 600), C[a], 'right', AMOUNT_W - 14);
        });
      } else {
        box(M, at + 4, W - 2 * M, 32, C.total, 6);
        text(r.labels.total + item.label, M + 12, at + 20, font(15, 700), C.ink);
        r.amounts.forEach((a, k) => text(plain(item[a]), amountX(k), at + 20, font(15, 700), C[a], 'right', AMOUNT_W - 14));
        if (r.amounts.length === 2) {
          const balance = item.income - item.expense;
          box(M, at + 40, W - 2 * M, 32, C.head, 6);
          text(r.labels.balance + item.label, M + 12, at + 56, font(15, 700), C.ink);
          text(`${balance < 0 ? '▼ ' : ''}${plain(balance)}`, amountX(1), at + 56, font(16, 700), balance < 0 ? C.neg : C.ink, 'right', AMOUNT_W * 2);
        }
      }
      at += item.h;
    }

    text(`${r.labels.app} · ${formatDate(todayIso(), r.locale)}`, M, H - 24, font(12), C.muted);
    if (pages.length > 1) text(`${index + 1} / ${pages.length}`, right, H - 24, font(12), C.muted, 'right');
    return canvas;
  }

  return { pageCount: pages.length, draw };
}
