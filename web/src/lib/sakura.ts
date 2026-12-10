/**
 * The sakura tree: a picture of how much of the month's income was kept.
 * Everything here is pure and deterministic (seeded), so the same month always
 * draws the same tree and flowers appear in a stable order as savings grow.
 */

export type SakuraStage = 'empty' | 'full' | 'bloom' | 'fall' | 'bare';

/** Savings 35%+ → full bloom; ~ -5% (spent more than earned) → bare. */
export function sakuraLevel(income: number, expense: number): number {
  if (income <= 0) return expense > 0 ? 0 : 0.3;
  const saved = (income - expense) / income;
  return Math.max(0, Math.min(1, (saved + 0.05) / 0.4));
}

export function sakuraStage(income: number, expense: number): SakuraStage {
  if (income <= 0 && expense <= 0) return 'empty';
  const level = sakuraLevel(income, expense);
  if (level >= 0.75) return 'full';
  if (level >= 0.45) return 'bloom';
  if (level >= 0.15) return 'fall';
  return 'bare';
}

/** Savings tree: blooms with progress toward the target; full bloom once reached. */
export type SavingsStage = 'empty' | 'budding' | 'blooming' | 'reached';

export function savingsLevel(saved: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(1, saved / target));
}

export function savingsStage(saved: number, target: number): SavingsStage {
  if (target <= 0 || saved <= 0) return 'empty';
  if (saved >= target) return 'reached';
  return saved * 2 >= target ? 'blooming' : 'budding';
}

export interface FallingPetal { x: number; y: number; s: number; color: string; dur: number; delay: number }
export interface FallenLeaf { x: number; y: number; r: number }

export interface SakuraScene {
  branches: string[];
  back: [string, string, string];
  backCenters: string;
  dots: [string, string, string, string, string];
  florets: [string, string, string];
  centers: string;
  flecks: string;
  carpet: [string, string];
  falling: FallingPetal[];
  fallen: FallenLeaf[];
  flowerCount: number;
}

export const SCENE_W = 350;
export const SCENE_H = 420;
const PINKS = ['#FFE6F0', '#FDD3E4', '#FBC0D6', '#F7A9C8'];

const f = (v: number) => v.toFixed(1);
export const circ = (x: number, y: number, r: number) =>
  `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`;
function ell(x: number, y: number, rx: number, ry: number, a: number) {
  const c = Math.cos(a) * rx;
  const s = Math.sin(a) * rx;
  const deg = f(a * 57.3);
  return `M${f(x - c)} ${f(y - s)}A${f(rx)} ${f(ry)} ${deg} 1 0 ${f(x + c)} ${f(y + s)}A${f(rx)} ${f(ry)} ${deg} 1 0 ${f(x - c)} ${f(y - s)}Z`;
}
/** Five-petal blossom as one SVG path. */
export function flower(x: number, y: number, pr: number, a0: number) {
  let o = '';
  for (let k = 0; k < 5; k++) {
    const a = a0 + k * 1.2566;
    o += ell(x + Math.cos(a) * pr, y + Math.sin(a) * pr, pr, pr * 0.68, a);
  }
  return o;
}

export function buildSakura(level: number): SakuraScene {
  let seed = 7;
  const R = () => {
    const x = Math.sin(seed++ * 12.9898 + 4.1) * 43758.5453;
    return x - Math.floor(x);
  };

  // ── branches: 6 levels of forking, then scaled to fit the frame ──
  const LEN = [86, 66, 50, 37, 26, 17];
  let br: string[][] = [];
  let tips: [number, number][] = [];
  let kx = 1;
  let ky = 1;
  const X = (x: number) => 176 + (x - 176) * kx;
  const Y = (y: number) => 380 + (y - 380) * ky;
  const grow = (x: number, y: number, a: number, d: number) => {
    const len = LEN[d] * (0.85 + R() * 0.3);
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len;
    const b = (R() - 0.5) * len * 0.4;
    const mx = (x + x2) / 2 - Math.sin(a) * b;
    const my = (y + y2) / 2 + Math.cos(a) * b;
    br[d].push(`M${f(X(x))} ${f(Y(y))}Q${f(X(mx))} ${f(Y(my))} ${f(X(x2))} ${f(Y(y2))}`);
    if (d >= 3) tips.push([X(x2), Y(y2)]);
    if (d === 5) return;
    const kids = d === 0 ? 3 : R() < 0.55 ? 2 : 3;
    const spread = d === 0 ? 1.15 : 0.95 - d * 0.06;
    for (let k = 0; k < kids; k++) {
      const t = k / (kids - 1) - 0.5;
      const na = Math.max(-Math.PI + 0.3, Math.min(-0.3, a + t * spread * 1.6 + (R() - 0.5) * 0.35));
      grow(x2, y2, na, d + 1);
    }
  };
  const build = () => {
    seed = 7;
    br = [[], [], [], [], [], []];
    tips = [];
    grow(176, 380, -Math.PI / 2, 0);
  };
  build();
  const halfW = Math.max(...tips.map((t) => Math.abs(t[0] - 176)));
  const topY = Math.min(...tips.map((t) => t[1]));
  kx = Math.min(1, 140 / halfW);
  ky = (380 - 56) / (380 - topY);
  build();

  const T = tips.length;
  const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const near = (i: number, spread: number): [number, number] => {
    const t = tips[(i * 37) % T];
    const a = R() * 6.283;
    const d = Math.sqrt(R()) * spread;
    return [cl(t[0] + Math.cos(a) * d, 6, 344), cl(t[1] + Math.sin(a) * d * 0.85 - 8, 8, 330)];
  };

  // ── back layer: larger, deeper-pink florets behind the branches ──
  const back: [string, string, string] = ['', '', ''];
  let backCenters = '';
  const nBack = Math.round(12 + 520 * level);
  for (let i = 0; i < nBack; i++) {
    const [x, y] = near(i, 34 * (0.55 + 0.45 * level));
    const pr = (2.8 + R() * 2.6) * (0.7 + 0.3 * level);
    back[i % 3] += flower(x, y + 3, pr, R() * 1.26);
    backCenters += circ(x, y + 3, pr * 0.3);
  }

  // ── front: loose petals, small florets, edge flecks ──
  const dots: [string, string, string, string, string] = ['', '', '', '', ''];
  const nDots = Math.round(30 + 1500 * level);
  for (let i = 0; i < nDots; i++) {
    const [x, y] = near(i * 3 + 1, 46 * (0.6 + 0.4 * level));
    const rr = 1.5 + R() * 1.9;
    dots[i % 5] += ell(x, y, rr, rr * 0.6, R() * 3.14);
  }
  const florets: [string, string, string] = ['', '', ''];
  let centers = '';
  const nFlorets = Math.round(10 + 240 * level);
  for (let i = 0; i < nFlorets; i++) {
    const [x, y] = near(i * 5 + 3, 44 * (0.6 + 0.4 * level));
    const pr = 2.1 + R() * 1.9;
    florets[i % 3] += flower(x, y, pr, R() * 1.26);
    centers += circ(x, y, pr * 0.32);
  }
  let flecks = '';
  for (let i = 0; i < Math.round(60 * level); i++) {
    const [x, y] = near(i * 7 + 2, 70);
    flecks += circ(x, y, 0.9 + R() * 1.2);
  }

  // ── ground: petal carpet grows as more is spent ──
  const carpet: [string, string] = ['', ''];
  const nCarpet = Math.round(120 + 380 * (1 - level));
  for (let i = 0; i < nCarpet; i++) {
    const a = R() * 6.283;
    const d = Math.sqrt(R());
    carpet[i % 2] += circ(176 + Math.cos(a) * d * 160, 398 + Math.sin(a) * d * 11, 1.1 + R() * 1.8);
  }

  const falling = Array.from({ length: Math.round(4 + 22 * (1 - level)) }, (_, i) => ({
    x: Math.round(30 + R() * 280),
    y: Math.round(60 + R() * 160),
    s: 0.6 + R() * 0.3,
    color: PINKS[i % 4],
    dur: Number((6 + R() * 5).toFixed(1)),
    delay: Number((-R() * 10).toFixed(1)),
  }));
  const fallen = Array.from({ length: Math.round(12 * (1 - level)) }, () => ({
    x: Math.round(30 + R() * 290),
    y: Math.round(388 + R() * 20),
    r: Math.round(R() * 180),
  }));

  return { branches: br.map((b) => b.join('')), back, backCenters, dots, florets, centers, flecks, carpet, falling, fallen, flowerCount: nBack + nFlorets };
}
