import { describe, expect, it } from 'vitest';
import { resolveTheme } from './theme';

describe('resolveTheme', () => {
  it('keeps an explicit choice at any hour', () => {
    expect(resolveTheme('light', 23)).toBe('light');
    expect(resolveTheme('dark', 12)).toBe('dark');
  });

  it('auto is light from 06:00 until 18:00', () => {
    expect(resolveTheme('auto', 5)).toBe('dark');
    expect(resolveTheme('auto', 6)).toBe('light');
    expect(resolveTheme('auto', 17)).toBe('light');
    expect(resolveTheme('auto', 18)).toBe('dark');
    expect(resolveTheme('auto', 0)).toBe('dark');
  });
});
