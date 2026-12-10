import { describe, expect, it } from 'vitest';
import { evaluate, resultToInput } from './calc';

describe('evaluate', () => {
  it('follows × ÷ before + −', () => {
    expect(evaluate('1200+350×2')).toBe(1900);
    expect(evaluate('100-20÷4')).toBe(95);
    expect(evaluate('10*3/2')).toBe(15);
  });

  it('accepts separators, decimals and a leading minus', () => {
    expect(evaluate('1,500.50+0.5')).toBe(1501);
    expect(evaluate('-50+80')).toBe(30);
    expect(evaluate('0.1+0.2')).toBe(0.3);
  });

  it('rounds to the satang', () => {
    expect(evaluate('100÷3')).toBe(33.33);
    expect(evaluate('200÷3')).toBe(66.67);
  });

  it('ignores a trailing operator; rejects broken input and ÷0', () => {
    expect(evaluate('100+')).toBe(100);
    expect(evaluate('')).toBeNull();
    expect(evaluate('5÷0')).toBeNull();
    expect(evaluate('5++2')).toBeNull();
    expect(evaluate('abc')).toBeNull();
  });
});

describe('resultToInput', () => {
  it('drops .00 for whole baht, keeps two decimals otherwise', () => {
    expect(resultToInput(1900)).toBe('1900');
    expect(resultToInput(12.5)).toBe('12.50');
  });
});
