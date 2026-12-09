import { useMemo } from 'react';
import { buildSakura, SCENE_H, SCENE_W } from '../lib/sakura';

const PETAL = 'M0 0C-4.5 -2.5 -6.5 -8 -4 -13C-2.5 -14.5 -1 -13.5 0 -11.5C1 -13.5 2.5 -14.5 4 -13C6.5 -8 4.5 -2.5 0 0Z';
const BARK_WIDTH = [19, 11, 7, 4.4, 2.6, 1.4];
const BARK_COLOR = ['#3E2A22', '#3E2A22', '#3E2A22', '#3E2A22', '#4A3229', '#5A3D31'];

/** The tree for one bloom level (0 bare … 1 full). Decorative; the page gives the text alternative. */
export function SakuraTree({ level, label }: { level: number; label: string }) {
  const s = useMemo(() => buildSakura(level), [level]);
  return (
    <svg className="scene" viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} role="img" aria-label={label}>
      <defs>
        <linearGradient id="sk-bark" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#3B2620" />
          <stop offset="0.55" stopColor="#5A3A2E" />
          <stop offset="1" stopColor="#2E1D18" />
        </linearGradient>
        <radialGradient id="sk-grass" cx="0.5" cy="0.2" r="0.8">
          <stop offset="0" style={{ stopColor: 'var(--grass-1)' }} />
          <stop offset="1" style={{ stopColor: 'var(--grass-2)' }} />
        </radialGradient>
        <radialGradient id="sk-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.9" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx="268" cy="78" r="70" fill="url(#sk-glow)" />
      <path d="M-10 352 C60 318 120 330 180 340 C240 350 300 318 360 334 L360 420 L-10 420 Z" style={{ fill: 'var(--hill)' }} />
      <ellipse cx="175" cy="410" rx="230" ry="44" fill="url(#sk-grass)" />
      <ellipse cx="178" cy="398" rx="70" ry="10" style={{ fill: 'var(--grass-3)' }} opacity="0.5" />

      {/* behind the branches */}
      <path d={s.back[0]} fill="#E07FA6" stroke="#CF6A94" strokeWidth="0.3" />
      <path d={s.back[1]} fill="#EC9DBC" stroke="#DA80A5" strokeWidth="0.3" />
      <path d={s.back[2]} fill="#F5BCD1" stroke="#E79AB9" strokeWidth="0.3" />
      <path d={s.backCenters} fill="#B52F66" />
      <path d={s.dots[0]} fill="#EC8DB0" opacity="0.7" />

      <path d="M146 404 C160 398 163 386 165 372 L187 372 C189 386 192 398 206 404 Z" fill="url(#sk-bark)" />
      <g fill="none" strokeLinecap="round">
        {s.branches.map((d, i) => (
          <path key={i} d={d} stroke={BARK_COLOR[i]} strokeWidth={BARK_WIDTH[i]} />
        ))}
      </g>
      <g fill="none" strokeLinecap="round" stroke="#8A6352" opacity="0.55" transform="translate(-2.5 0)">
        <path d={s.branches[0]} strokeWidth="5" />
        <path d={s.branches[1]} strokeWidth="2.6" />
        <path d={s.branches[2]} strokeWidth="1.4" />
      </g>

      {/* in front of the branches */}
      <path d={s.dots[1]} fill="#F7A6C4" />
      <path d={s.dots[2]} fill="#FBC6D9" />
      <path d={s.dots[3]} fill="#FDE3EE" />
      <path d={s.dots[4]} fill="#FFFFFF" opacity="0.8" />
      <path d={s.florets[0]} fill="#F6A9C5" stroke="#E58AAE" strokeWidth="0.3" />
      <path d={s.florets[1]} fill="#FCD0E0" stroke="#EFA3C2" strokeWidth="0.3" />
      <path d={s.florets[2]} fill="#FFF1F6" stroke="#F4B6CD" strokeWidth="0.3" />
      <path d={s.centers} fill="#C93A72" />
      <path d={s.flecks} fill="#F29CBD" />

      <path d={s.carpet[0]} fill="#F3A3C1" />
      <path d={s.carpet[1]} fill="#FAC8DA" />
      {s.fallen.map((l, i) => (
        <ellipse key={i} cx={l.x} cy={l.y} rx="5.5" ry="3" fill="#B99A62" transform={`rotate(${l.r} ${l.x} ${l.y})`} />
      ))}

      {s.falling.map((p, i) => (
        <g key={i} transform={`translate(${p.x} ${p.y}) scale(${p.s.toFixed(2)})`}>
          <path className="petal-fall" d={PETAL} fill={p.color} stroke="#EFA3C2" strokeWidth="0.5" style={{ animationDuration: `${p.dur}s`, animationDelay: `${p.delay}s` }} />
        </g>
      ))}
    </svg>
  );
}
