import { describe, expect, it } from 'vitest';
import { evaluate, formatResult, resultToInput, unusableReason } from './calc';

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

describe('formatResult', () => {
  it('shows 2 decimals unless whole, with thousands separators', () => {
    expect(formatResult(2000.5, 'en')).toBe('2,000.50');
    expect(formatResult(2000.5, 'th')).toBe('2,000.50');
    expect(formatResult(1900, 'en')).toBe('1,900');
    expect(formatResult(33.33, 'en')).toBe('33.33');
  });

  it('uses a real minus sign for negatives', () => {
    expect(formatResult(-30, 'en')).toBe('−30');
    expect(formatResult(-12.5, 'th')).toBe('−12.50');
  });
});

describe('unusableReason', () => {
  it('is null for a usable result or a half-typed expression', () => {
    expect(unusableReason('1200+350×2')).toBeNull();
    expect(unusableReason('')).toBeNull();
    expect(unusableReason('-')).toBeNull();
    expect(unusableReason('5÷0.')).toBeNull(); // still typing 0.5
  });

  it('explains zero / negative, too large and division by zero', () => {
    expect(unusableReason('50-80')).toBe('notPositive');
    expect(unusableReason('5-5')).toBe('notPositive');
    expect(unusableReason('999999999.99+0.01')).toBe('tooLarge');
    expect(unusableReason('999999999.99')).toBeNull();
    expect(unusableReason('5÷0')).toBe('divZero');
    expect(unusableReason('5÷0+3')).toBe('divZero');
    expect(unusableReason('5÷0.00')).toBe('divZero');
    expect(unusableReason('5÷0.5')).toBeNull();
  });
});
