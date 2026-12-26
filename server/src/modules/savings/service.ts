import { AppError } from '../../shared/errors.js';
import type { EventBus } from '../../shared/events.js';
import { addMonths, currentMonth, todayInBangkok, type Clock } from '../../shared/time.js';
import type { SavingsDeposit, SavingsGoal, SavingsRepo } from './repo.js';

export interface MonthlyPlan {
  /** Months left to save, counting the current month; 0 once the target month has passed. */
  monthsLeft: number;
  /** Satang to put away each remaining month (rounded up); the whole remainder when overdue. */
  perMonth: number;
  overdue: boolean;
}

export interface GoalView extends SavingsGoal {
  /** saved ÷ target; may exceed 1 once the goal is passed. */
  progress: number;
  /** Only when the goal has a target month and is not yet reached. */
  plan: MonthlyPlan | null;
}

const monthIndex = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return y * 12 + (mm - 1);
};

/**
 * How much to save per month: what is still missing ÷ months left, where the current
 * month counts (saving in December toward a June goal = 7 months: Dec … Jun).
 */
export function monthlyPlan(saved: number, target: number, targetMonth: string | null, nowMonth: string): MonthlyPlan | null {
  const remaining = target - saved;
  if (!targetMonth || remaining <= 0) return null;
  const monthsLeft = monthIndex(targetMonth) - monthIndex(nowMonth) + 1;
  if (monthsLeft <= 0) return { monthsLeft: 0, perMonth: remaining, overdue: true };
  return { monthsLeft, perMonth: Math.ceil(remaining / monthsLeft), overdue: false };
}

export interface GoalsOverview {
  goals: GoalView[];
  totals: { target: number; saved: number; progress: number; perMonth: number };
}

const progressOf = (saved: number, target: number) => (target > 0 ? Math.round((saved / target) * 10000) / 10000 : 0);

/**
 * Savings goals live apart from the ledger: nothing here touches `entries`, so the
 * monthly balance (income − expense) is never affected by money put into a goal.
 */
export class SavingsService {
  constructor(private d: { repo: SavingsRepo; events: EventBus; clock: Clock }) {}

  private view = (g: SavingsGoal): GoalView => ({
    ...g,
    progress: progressOf(g.saved, g.targetAmount),
    plan: monthlyPlan(g.saved, g.targetAmount, g.targetMonth, currentMonth(this.d.clock.now())),
  });

  async overview(userId: string): Promise<GoalsOverview> {
    const goals = (await this.d.repo.forUser(userId).listGoals()).map(this.view);
    const target = goals.reduce((s, g) => s + g.targetAmount, 0);
    const saved = goals.reduce((s, g) => s + g.saved, 0);
    // Sum of what every on-track goal asks for this month.
    const perMonth = goals.reduce((s, g) => s + (g.plan && !g.plan.overdue ? g.plan.perMonth : 0), 0);
    return { goals, totals: { target, saved, progress: progressOf(saved, target), perMonth } };
  }

  async createGoal(userId: string, input: { name: string; targetAmount: number; targetMonth?: string | null }): Promise<GoalView> {
    return this.view(await this.d.repo.forUser(userId).createGoal(input));
  }

  async updateGoal(
    userId: string,
    id: string,
    patch: { name?: string; targetAmount?: number; targetMonth?: string | null },
  ): Promise<GoalView> {
    const goal = await this.d.repo.forUser(userId).updateGoal(id, patch, this.d.clock.now());
    if (!goal) throw new AppError('NOT_FOUND');
    return this.view(goal);
  }

  async removeGoal(userId: string, id: string): Promise<void> {
    if (!(await this.d.repo.forUser(userId).softDeleteGoal(id, this.d.clock.now()))) throw new AppError('NOT_FOUND');
  }

  /** Undoes a delete, deposits included. */
  async restoreGoal(userId: string, id: string): Promise<GoalView> {
    const goal = await this.d.repo.forUser(userId).restoreGoal(id, this.d.clock.now());
    if (!goal) throw new AppError('NOT_FOUND');
    return this.view(goal);
  }

  /** Keeps this order of goals; no ids puts them back by age. */
  arrangeGoals(userId: string, ids: string[]): Promise<void> {
    return this.d.repo.forUser(userId).arrangeGoals(ids);
  }

  /** Keeps this order of a goal's deposits within each day; no ids puts them back by time added. */
  arrangeDeposits(userId: string, goalId: string, ids: string[]): Promise<void> {
    return this.d.repo.forUser(userId).arrangeDeposits(goalId, ids);
  }

  async restoreDeposit(userId: string, id: string): Promise<{ deposit: SavingsDeposit; goal: GoalView }> {
    const repo = this.d.repo.forUser(userId);
    const deposit = await repo.restoreDeposit(id, this.d.clock.now());
    if (!deposit) throw new AppError('NOT_FOUND');
    return { deposit, goal: this.view((await repo.getGoal(deposit.goalId))!) };
  }

  async deposits(userId: string, goalId: string): Promise<{ goal: GoalView; deposits: SavingsDeposit[] }> {
    const repo = this.d.repo.forUser(userId);
    const goal = await repo.getGoal(goalId);
    if (!goal) throw new AppError('NOT_FOUND');
    return { goal: this.view(goal), deposits: await repo.listDeposits(goalId) };
  }

  async deposit(
    userId: string,
    goalId: string,
    input: { amount: number; occurredOn?: string; noteId?: string | null; noteItemIds?: string[] },
  ): Promise<{ deposit: SavingsDeposit; goal: GoalView }> {
    const repo = this.d.repo.forUser(userId);
    const deposit = await repo.createDeposit(goalId, {
      amount: input.amount,
      occurredOn: input.occurredOn ?? todayInBangkok(this.d.clock.now()),
      noteId: input.noteId,
      noteItemIds: input.noteItemIds,
    });
    if (!deposit) throw new AppError('NOT_FOUND');
    await this.d.events.emit('savings.deposited', { userId, goalId, depositId: deposit.id, amount: deposit.amount });
    return { deposit, goal: this.view((await repo.getGoal(goalId))!) };
  }

  async updateDeposit(
    userId: string,
    id: string,
    patch: { amount?: number; occurredOn?: string },
  ): Promise<{ deposit: SavingsDeposit; goal: GoalView }> {
    const repo = this.d.repo.forUser(userId);
    const deposit = await repo.updateDeposit(id, patch, this.d.clock.now());
    if (!deposit) throw new AppError('NOT_FOUND');
    return { deposit, goal: this.view((await repo.getGoal(deposit.goalId))!) };
  }

  /**
   * The monthly plan as to-do items: one per month left (this month counts), each the
   * monthly amount, the last one whatever remains. Null when there is no plan to follow.
   */
  async todoPlan(userId: string, goalId: string): Promise<{ goal: GoalView; months: { month: string; amount: number }[] }> {
    const goal = await this.d.repo.forUser(userId).getGoal(goalId);
    if (!goal) throw new AppError('NOT_FOUND');
    if (goal.noteId) throw new AppError('NOTE_ALREADY_LINKED');
    const view = this.view(goal);
    if (!view.plan || view.plan.overdue) throw new AppError('GOAL_NO_PLAN');
    const now = currentMonth(this.d.clock.now());
    let left = goal.targetAmount - goal.saved;
    const months = [];
    for (let i = 0; i < view.plan.monthsLeft && left > 0; i++) {
      const amount = Math.min(view.plan.perMonth, left);
      months.push({ month: addMonths(now, i), amount });
      left -= amount;
    }
    return { goal: view, months };
  }

  async attachTodo(userId: string, goalId: string, noteId: string): Promise<GoalView> {
    const repo = this.d.repo.forUser(userId);
    if (!(await repo.setGoalNote(goalId, noteId, this.d.clock.now()))) throw new AppError('NOTE_ALREADY_LINKED');
    return this.view((await repo.getGoal(goalId))!);
  }

  /** Deposits made from these notes, and goals whose to-do note they are. */
  async byNotes(userId: string, noteIds: string[]) {
    const repo = this.d.repo.forUser(userId);
    const [deposits, goals] = await Promise.all([repo.depositsByNotes(noteIds), repo.goalsByNotes(noteIds)]);
    return { deposits, goals: goals.map(this.view) };
  }

  async removeDeposit(userId: string, id: string): Promise<void> {
    if (!(await this.d.repo.forUser(userId).softDeleteDeposit(id, this.d.clock.now()))) throw new AppError('NOT_FOUND');
  }
}
