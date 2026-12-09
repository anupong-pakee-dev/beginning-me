import { describe, expect, it } from 'vitest';
import { buildSakura, sakuraLevel, sakuraStage, savingsLevel, savingsStage } from './sakura';

describe('sakura level and stage', () => {
  it('maps the share of income kept to a bloom level', () => {
    expect(sakuraLevel(100, 65)).toBeCloseTo(1); // kept 35% → full
    expect(sakuraLevel(100, 105)).toBe(0); // spent 5% more than earned → bare
    expect(sakuraLevel(100, 200)).toBe(0);
    expect(sakuraLevel(0, 50)).toBe(0);
  });

  it('names the stage', () => {
    expect(sakuraStage(4_500_000, 3_255_000)).toBe('full'); // kept 28%
    expect(sakuraStage(4_000_000, 3_550_000)).toBe('fall'); // kept 11%
    expect(sakuraStage(4_200_000, 4_430_000)).toBe('bare'); // negative
    expect(sakuraStage(0, 0)).toBe('empty');
  });
});

describe('savings tree', () => {
  it('blooms with progress toward the target and caps at full', () => {
    expect(savingsLevel(0, 1000)).toBe(0);
    expect(savingsLevel(490, 1000)).toBeCloseTo(0.49);
    expect(savingsLevel(1000, 1000)).toBe(1);
    expect(savingsLevel(1500, 1000)).toBe(1);
    expect(savingsLevel(100, 0)).toBe(0);
  });

  it('names the stage: 0% · <50% · 50–<100% · 100%+', () => {
    expect(savingsStage(0, 1000)).toBe('empty');
    expect(savingsStage(490, 1000)).toBe('budding');
    expect(savingsStage(500, 1000)).toBe('blooming');
    expect(savingsStage(990, 1000)).toBe('blooming');
    expect(savingsStage(1000, 1000)).toBe('reached');
    expect(savingsStage(1500, 1000)).toBe('reached');
  });
});

describe('buildSakura', () => {
  it('is deterministic and grows with the level', () => {
    const a = buildSakura(0.5);
    expect(buildSakura(0.5)).toEqual(a);
    const bare = buildSakura(0);
    const full = buildSakura(1);
    expect(full.flowerCount).toBeGreaterThan(bare.flowerCount * 10);
    expect(full.falling.length).toBeLessThan(bare.falling.length);
  });

  it('keeps the crown inside the scene', () => {
    const s = buildSakura(1);
    const xs = [...s.florets.join('').matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(350);
  });
});
