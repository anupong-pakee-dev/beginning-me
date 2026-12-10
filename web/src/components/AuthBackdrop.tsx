import { useMemo } from 'react';
import { circ, flower } from '../lib/sakura';

const W = 1440;
const H = 900;

// Sakura branches reaching in from the top corners: [start, control, end].
const BRANCHES: [number, number, number, number, number, number][] = [
  [-30, 130, 170, 150, 340, 92],
  [150, 138, 220, 196, 312, 212],
  [262, 112, 322, 62, 408, 48],
  [-20, 36, 92, 62, 176, 30],
  [1470, 76, 1290, 114, 1126, 82],
  [1300, 98, 1236, 164, 1146, 178],
  [1196, 90, 1158, 40, 1078, 28],
  [1470, 196, 1390, 206, 1318, 256],
];

const ridge = (x: number, base: number, amp: number, len: number, phase: number) => base + amp * Math.sin(x / len + phase);

function hill(base: number, amp: number, len: number, phase: number) {
  let d = `M-20 ${H}`;
  for (let x = -20; x <= W + 20; x += 40) d += `L${x} ${ridge(x, base, amp, len, phase).toFixed(1)}`;
  return d + `L${W + 20} ${H}Z`;
}

/**
 * Drawn sakura landscape behind the sign-in pages. Colours come from CSS
 * variables, so it turns into a night scene with the dark theme.
 */
export function AuthBackdrop() {
  const scene = useMemo(() => {
    let seed = 5;
    const R = () => {
      const x = Math.sin(seed++ * 12.9898 + 4.1) * 43758.5453;
      return x - Math.floor(x);
    };

    // blossoms along each branch, denser toward the tips
    const blossoms: [string, string, string] = ['', '', ''];
    let centers = '';
    for (const [x0, y0, cx, cy, x1, y1] of BRANCHES) {
      for (let i = 0; i < 26; i++) {
        const t = 0.12 + 0.88 * Math.sqrt(R());
        const bx = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1;
        const by = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1;
        const a = R() * 6.283;
        const r = R() * 30;
        const x = bx + Math.cos(a) * r;
        const y = by + Math.sin(a) * r * 0.8;
        const pr = 4 + R() * 5;
        blossoms[i % 3] += flower(x, y, pr, R() * 1.26);
        centers += circ(x, y, pr * 0.3);
      }
    }

    // round sakura groves sitting on the middle hills
    const groves: [string, string, string] = ['', '', ''];
    for (let x = -40; x <= W + 40; x += 34 + R() * 26) {
      const y = ridge(x, 640, 26, 170, 0.6) + 6;
      for (let k = 0; k < 3; k++) {
        const r = 18 + R() * 20;
        groves[(k + Math.round(x)) % 3] += circ(x + (k - 1) * r * 0.8, y - r * 0.55 - k * 4, r);
      }
    }

    const stars = Array.from({ length: 34 }, () => [R() * W, R() * 360, 0.8 + R() * 1.3, R() * 4] as const);
    return { blossoms, centers, groves, stars };
  }, []);

  return (
    <svg className="auth-backdrop" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="bd-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="0.4" stopColor="#FFE7EF" stopOpacity="0.55" />
          <stop offset="1" stopColor="#FFE7EF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="bd-moonglow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FFF1C9" stopOpacity="0.4" />
          <stop offset="1" stopColor="#FFE3B0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bd-mist" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--bd-mist)', stopOpacity: 0 }} />
          <stop offset="1" style={{ stopColor: 'var(--bd-mist)', stopOpacity: 0.85 }} />
        </linearGradient>
      </defs>

      {/* day: soft sun · night: moon and stars */}
      <circle className="sky-sun" cx="1010" cy="300" r="260" fill="url(#bd-sun)" />
      <g className="sky-night">
        {scene.stars.map(([x, y, r, d], i) => (
          <circle key={i} className="star" cx={x.toFixed(0)} cy={y.toFixed(0)} r={r.toFixed(1)} fill="#FFF6E0" style={{ animationDelay: `${d.toFixed(1)}s` }} />
        ))}
        <circle cx="1010" cy="250" r="150" fill="url(#bd-moonglow)" />
        <circle cx="1010" cy="250" r="38" fill="#FCF1D2" />
        <circle cx="998" cy="238" r="7" fill="#E9D6A6" opacity="0.5" />
        <circle cx="1024" cy="262" r="5" fill="#E9D6A6" opacity="0.5" />
      </g>

      {/* distant mountain with a snowy cap */}
      <path d="M380 600 L640 330 Q720 262 800 330 L1080 600 Z" style={{ fill: 'var(--bd-far)' }} />
      <path d="M640 330 Q720 262 800 330 L772 352 L744 336 L720 360 L694 338 L668 356 Z" style={{ fill: 'var(--bd-snow)' }} />
      <path d={hill(560, 22, 210, 1.4)} style={{ fill: 'var(--bd-far)' }} opacity="0.75" />
      <rect x="0" y="470" width={W} height="200" fill="url(#bd-mist)" />

      {/* middle hills with groves */}
      <path d={scene.groves[0]} style={{ fill: 'var(--bd-grove-1)' }} />
      <path d={scene.groves[1]} style={{ fill: 'var(--bd-grove-2)' }} />
      <path d={scene.groves[2]} style={{ fill: 'var(--bd-grove-3)' }} />
      <path d={hill(640, 26, 170, 0.6)} style={{ fill: 'var(--bd-mid)' }} />
      <path d={hill(760, 24, 140, 2.2)} style={{ fill: 'var(--bd-near)' }} />

      {/* branches from the corners */}
      <g fill="none" strokeLinecap="round" style={{ stroke: 'var(--bd-bark)' }}>
        {BRANCHES.map(([x0, y0, cx, cy, x1, y1], i) => (
          <path key={i} d={`M${x0} ${y0}Q${cx} ${cy} ${x1} ${y1}`} strokeWidth={i % 4 === 0 ? 9 : 5} />
        ))}
      </g>
      <path d={scene.blossoms[0]} style={{ fill: 'var(--bd-petal-1)' }} />
      <path d={scene.blossoms[1]} style={{ fill: 'var(--bd-petal-2)' }} />
      <path d={scene.blossoms[2]} style={{ fill: 'var(--bd-petal-3)' }} />
      <path d={scene.centers} style={{ fill: 'var(--bd-center)' }} />
    </svg>
  );
}
