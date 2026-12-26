import { describe, expect, it } from 'vitest';
import { dropIndex, mergeOrder, move, nearestIndex, placeWhile, withinGroup } from './reorder';

describe('reorder', () => {
  it('moves an item up and down', () => {
    expect(move(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(move(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(move(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  it('finds the drop place from the pointer', () => {
    const mids = [30, 90, 150];
    expect(dropIndex(mids, 0, 30)).toBe(0);
    expect(dropIndex(mids, 0, 100)).toBe(1);
    expect(dropIndex(mids, 0, 999)).toBe(2);
    expect(dropIndex(mids, 2, 80)).toBe(1);
    expect(dropIndex(mids, 2, -5)).toBe(0);
  });

  it('finds the nearest card in a grid', () => {
    const centres = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }];
    expect(nearestIndex(centres, { x: 40, y: 10 })).toBe(0);
    expect(nearestIndex(centres, { x: 60, y: 10 })).toBe(1);
    expect(nearestIndex(centres, { x: 10, y: 400 })).toBe(2);
  });

  it('makes room the same way the drop will land', () => {
    for (const [from, to] of [[0, 2], [3, 1], [1, 1]]) {
      const after = move([0, 1, 2, 3], from, to);
      expect([0, 1, 2, 3].map((i) => placeWhile(i, from, to))).toEqual([0, 1, 2, 3].map((i) => after.indexOf(i)));
    }
  });

  it('stays within the same day', () => {
    const days = ['b', 'b', 'a', 'a', 'a'];
    expect(withinGroup(days, 0, 4)).toBe(1);
    expect(withinGroup(days, 3, 0)).toBe(2);
    expect(withinGroup(days, 2, 3)).toBe(3);
  });

  it('rearranges one type without moving the other, and ignores unknown ids', () => {
    const all = ['e1', 'i1', 'e2', 'i2', 'e3'].map((id) => ({ id }));
    const ids = (l: { id: string }[]) => l.map((x) => x.id);
    expect(ids(mergeOrder(all, ['e3', 'e1', 'e2']))).toEqual(['e3', 'i1', 'e1', 'i2', 'e2']);
    expect(ids(mergeOrder(all, ['gone', 'e2', 'e1']))).toEqual(['e2', 'i1', 'e1', 'i2', 'e3']);
  });
});
