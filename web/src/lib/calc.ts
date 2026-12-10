/**
 * Tiny arithmetic for the amount calculator: + − × ÷ with the usual precedence.
 * No eval: the expression is tokenized and folded by hand.
 */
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
  const s = expr.replace(/[,\s฿]/g, '');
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
