import { describe, expect, it } from 'vitest';
import en from './en.json';
import ja from './ja.json';
import th from './th.json';

/** Every text by its path, with the {{values}} it uses. */
function texts(node: unknown, path = ''): Map<string, string> {
  if (typeof node === 'string') return new Map([[path, [...node.matchAll(/\{\{\w+\}\}/g)].map((m) => m[0]).sort().join()]]);
  return new Map(Object.entries(node as object).flatMap(([k, v]) => [...texts(v, `${path}.${k}`)]));
}

/** English alone needs a singular form. */
const withoutSingular = (m: Map<string, string>) => new Map([...m].filter(([k]) => !k.endsWith('_one')));

describe('translations', () => {
  it('every language has the same texts with the same values', () => {
    const base = withoutSingular(texts(th));
    for (const other of [en, ja]) {
      const t = withoutSingular(texts(other));
      expect([...t.keys()].sort()).toEqual([...base.keys()].sort());
      for (const [k, values] of base) expect(`${k} ${t.get(k)}`).toBe(`${k} ${values}`);
    }
  });
});
