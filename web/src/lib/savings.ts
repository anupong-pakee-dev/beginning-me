/** Mirrors the server's monthly plan so the goal form can preview it while typing. */
export interface MonthlyPlan {
  /** Months left to save, counting the current month; 0 once the target month has passed. */
  monthsLeft: number;
  /** Satang per remaining month (rounded up); the whole remainder when overdue. */
  perMonth: number;
  overdue: boolean;
}

const monthIndex = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return y * 12 + (mm - 1);
};

/** What is still missing ÷ months left, where the current month counts (Dec → Jun = 7). */
export function monthlyPlan(saved: number, target: number, targetMonth: string | null, nowMonth: string): MonthlyPlan | null {
  const remaining = target - saved;
  if (!targetMonth || remaining <= 0) return null;
  const monthsLeft = monthIndex(targetMonth) - monthIndex(nowMonth) + 1;
  if (monthsLeft <= 0) return { monthsLeft: 0, perMonth: remaining, overdue: true };
  return { monthsLeft, perMonth: Math.ceil(remaining / monthsLeft), overdue: false };
}
