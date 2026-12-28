import { describe, expect, it } from 'vitest';
import { afterCheck } from './liveNotes';

describe('afterCheck', () => {
  it('adds deleted notes, frees restored ones and leaves notes that were not asked about', () => {
    const next = afterCheck(new Set(['restored', 'elsewhere']), ['kept', 'restored', 'deleted'], ['kept', 'restored']);
    expect([...next].sort()).toEqual(['deleted', 'elsewhere']);
  });
});
