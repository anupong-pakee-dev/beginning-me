import type { LedgerService } from '../ledger/service.js';
import { addMonths, lastNMonths, monthRange } from '../../shared/time.js';

export interface MonthSummary {
  month: string;
  income: number;
  expense: number;
  /** balance = total income − total expense */
  balance: number;
}

/** The core formula. Amounts are integer satang, so this is exact. */
export function computeBalance(income: number, expense: number): number {
  return income - expense;
}

/** Reads ledger data only through LedgerService, never the entries table. */
export class ReportsService {
  constructor(private ledger: LedgerService) {}

  async summary(userId: string, month: string): Promise<MonthSummary> {
    const totals = (await this.ledger.totalsByMonth(userId, monthRange(month))).get(month);
    const income = totals?.income ?? 0;
    const expense = totals?.expense ?? 0;
    return { month, income, expense, balance: computeBalance(income, expense) };
  }

  /** The last `months` months ending at `endMonth`, oldest first; months without entries are zeros. */
  async monthly(userId: string, months: number, endMonth: string): Promise<MonthSummary[]> {
    const list = lastNMonths(months, endMonth);
    const totals = await this.ledger.totalsByMonth(userId, {
      from: `${list[0]}-01`,
      to: `${addMonths(endMonth, 1)}-01`,
    });
    return list.map((month) => {
      const t = totals.get(month);
      const income = t?.income ?? 0;
      const expense = t?.expense ?? 0;
      return { month, income, expense, balance: computeBalance(income, expense) };
    });
  }
}
