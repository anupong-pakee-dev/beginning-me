/**
 * Tiny arithmetic for the amount calculator: + − × ÷ with the usual precedence.
 * No eval: the expression is tokenized and folded by hand.
 */
import { numberLocale, type Locale } from './format';

export type Op = '+' | '-' | '×' | '÷';
export const OPS: Op[] = ['+', '-', '×', '÷'];

const OP_ALIASES: Record<string, Op> = { '+': '+', '-': '-', '−': '-', '*': '×', x: '×', X: '×', '×': '×', '/': '÷', '÷': '÷' };

/** Maps a typed character to an operator, or undefined. */
export const toOp = (ch: string): Op | undefined => OP_ALIASES[ch];

/** Rounds to the satang, nudging away float noise (0.1 + 0.2 → 0.3). */
const round2 = (n: number) => Math.round((n + Math.sign(n) * Number.EPSILON) * 100) / 100;

/**
 * '1,200+350×2' → 1900. Returns null for an empty or broken expression, or division by zero.
 * A trailing operator is ignored, so a half-typed '100+' still shows 100.
 */
export function evaluate(expr: string): number | null {
  const s = expr.normalize('NFKC').replace(/[,\s฿]/g, '');
  if (!s) return null;
  const nums: number[] = [];
  const ops: Op[] = [];
  let i = 0;
  let expectNum = true;
  while (i < s.length) {
    const ch = s[i];
    if (expectNum) {
      const m = /^-?(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (!m) return null;
      nums.push(Number(m[0]));
      i += m[0].length;
      expectNum = false;
    } else {
      const op = toOp(ch);
      if (!op) return null;
      ops.push(op);
      i++;
      expectNum = true;
    }
  }
  if (expectNum) ops.pop(); // trailing operator
  if (nums.length === 0) return null;

  // × and ÷ first, then + and − left to right.
  const terms: number[] = [nums[0]];
  const addOps: Op[] = [];
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    const n = nums[k + 1];
    if (op === '×') terms[terms.length - 1] *= n;
    else if (op === '÷') {
      if (n === 0) return null;
      terms[terms.length - 1] /= n;
    } else {
      terms.push(n);
      addOps.push(op);
    }
  }
  let total = terms[0];
  addOps.forEach((op, k) => (total = op === '+' ? total + terms[k + 1] : total - terms[k + 1]));
  return Number.isFinite(total) ? round2(total) : null;
}

/** 1900 → '1900', 12.5 → '12.50': the form the amount input already accepts. */
export const resultToInput = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** Largest amount an amount field takes: ฿999,999,999.99. */
const MAX_BAHT = 999_999_999.99;

/**
 * Result for the calculator screen: always 2 decimals unless whole (2,000.50, not 2,000.5),
 * and a real minus sign (−30) to match the operator shown in the expression.
 */
export function formatResult(n: number, locale: Locale): string {
  const whole = Number.isInteger(n);
  const s = new Intl.NumberFormat(numberLocale[locale], {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(Math.abs(n));
  return n < 0 ? `−${s}` : s;
}

export type UnusableReason = 'notPositive' | 'tooLarge' | 'divZero';

/** Why "use this amount" is off, or null when the result can go into the field (or nothing to say yet). */
export function unusableReason(expr: string): UnusableReason | null {
  const s = expr.replace(/[,\s฿]/g, '');
  const result = evaluate(s);
  if (result === null) {
    // A divisor that is all zeros and already finished (followed by an operator or the end).
    return /[÷/]0+(\.0*)?(?=$|[+\-−×÷*/xX])/.test(s) && !/[÷/]0+\.$/.test(s) ? 'divZero' : null;
  }
  if (result <= 0) return 'notPositive';
  if (result > MAX_BAHT) return 'tooLarge';
  return null;
}
