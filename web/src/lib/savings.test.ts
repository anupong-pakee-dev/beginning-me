import { describe, expect, it } from 'vitest';
import { monthlyPlan } from './savings';

describe('monthlyPlan', () => {
  it('counts the current month and rounds up to the satang', () => {
    expect(monthlyPlan(0, 70_000, '2027-06', '2026-12')).toEqual({ monthsLeft: 7, perMonth: 10_000, overdue: false });
    expect(monthlyPlan(10_000, 70_000, '2027-06', '2026-12')).toEqual({ monthsLeft: 7, perMonth: 8_572, overdue: false });
    expect(monthlyPlan(0, 1_000, '2026-12', '2026-12')).toEqual({ monthsLeft: 1, perMonth: 1_000, overdue: false });
  });

  it('nothing to plan without a month or once reached; overdue after the month', () => {
    expect(monthlyPlan(0, 1_000, null, '2026-12')).toBeNull();
    expect(monthlyPlan(1_000, 1_000, '2027-01', '2026-12')).toBeNull();
    expect(monthlyPlan(200, 1_000, '2026-10', '2026-12')).toEqual({ monthsLeft: 0, perMonth: 800, overdue: true });
  });
});
