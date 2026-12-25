import { describe, expect, it } from 'vitest';
import { buildGround, buildTree, layoutTree, openBlossoms, sakuraLevel, sakuraStage, savingsLevel, savingsStage, SCENE_H, SCENE_W } from './sakura';

describe('sakura level and stage', () => {
  it('maps the share of income kept to a bloom level', () => {
    expect(sakuraLevel(100, 65)).toBeCloseTo(1); // kept 35% → full
    expect(sakuraLevel(100, 105)).toBe(0); // spent 5% more than earned → bare
    expect(sakuraLevel(100, 200)).toBe(0);
    expect(sakuraLevel(0, 50)).toBe(0);
  });

  it('shows a month without entries as an empty tree', () => {
    expect(sakuraLevel(0, 0)).toBeNull();
    expect(openBlossoms(null, 1000)).toBe(0);
    expect(buildGround(null)).toEqual({ carpet: ['', ''], falling: [], fallen: [] });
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

describe('sakura tree', () => {
  const tree = buildTree();

  it('is deterministic and opens more flowers as the level grows', () => {
    expect(buildTree()).toEqual(tree);
    const total = tree.blossoms.length;
    expect(openBlossoms(1, total)).toBe(total);
    expect(openBlossoms(0.5, total)).toBeGreaterThan(openBlossoms(0.2, total));
    expect(total).toBeGreaterThan(openBlossoms(0, total) * 10);
  });

  it('drops more petals as the tree empties', () => {
    expect(buildGround(0.5)).toEqual(buildGround(0.5));
    expect(buildGround(1).falling.length).toBeLessThan(buildGround(0).falling.length);
  });

  it('keeps every flower inside the scene', () => {
    const at = layoutTree(tree.branches, new Float32Array(tree.branches.length * 6));
    for (const b of tree.blossoms) {
      const o = b.branch * 6;
      const r = b.size / 2;
      for (const [start, tip, off, max] of [[at[o], at[o + 4], b.dx, SCENE_W], [at[o + 1], at[o + 5], b.dy, SCENE_H]]) {
        const v = start + (tip - start) * b.t + off;
        expect(v - r).toBeGreaterThanOrEqual(0);
        expect(v + r).toBeLessThanOrEqual(max);
      }
    }
  });
});
