import type { Db } from '../../shared/db.js';

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number; // satang
  targetMonth: string | null; // 'YYYY-MM' (CE), the month the user wants to reach the goal by
  saved: number; // satang, SUM of live deposits
  createdAt: string;
  updatedAt: string;
}

export interface SavingsDeposit {
  id: string;
  goalId: string;
  amount: number; // satang
  occurredOn: string; // YYYY-MM-DD (CE)
  createdAt: string;
  updatedAt: string;
}

const GOAL_COLS = `g.id, g.name, g.target_amount AS "targetAmount", to_char(g.target_month, 'YYYY-MM') AS "targetMonth",
  COALESCE((SELECT SUM(d.amount) FROM savings_deposits d WHERE d.goal_id = g.id AND d.deleted_at IS NULL), 0)::bigint AS saved,
  g.created_at AS "createdAt", g.updated_at AS "updatedAt"`;

const DEP_COLS = `id, goal_id AS "goalId", amount, occurred_on::text AS "occurredOn",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

const iso = (v: string) => new Date(v).toISOString();
const mapGoal = (r: SavingsGoal): SavingsGoal => ({
  ...r,
  targetAmount: Number(r.targetAmount),
  saved: Number(r.saved),
  createdAt: iso(r.createdAt),
  updatedAt: iso(r.updatedAt),
});
const mapDep = (r: SavingsDeposit): SavingsDeposit => ({
  ...r,
  amount: Number(r.amount),
  createdAt: iso(r.createdAt),
  updatedAt: iso(r.updatedAt),
});

/**
 * Data access for `savings_goals` and `savings_deposits`. As with the ledger, the only
 * way in is `forUser(userId)`, so every query is filtered by user_id at this layer.
 */
export class SavingsRepo {
  constructor(private db: Db) {}

  forUser(userId: string) {
    const db = this.db;
    const getGoal = async (id: string): Promise<SavingsGoal | undefined> => {
      const rows = await db.query<SavingsGoal>(
        `SELECT ${GOAL_COLS} FROM savings_goals g WHERE g.user_id = $1 AND g.id = $2 AND g.deleted_at IS NULL`,
        [userId, id],
      );
      return rows[0] && mapGoal(rows[0]);
    };

    return {
      async listGoals(): Promise<SavingsGoal[]> {
        const rows = await db.query<SavingsGoal>(
          `SELECT ${GOAL_COLS} FROM savings_goals g
           WHERE g.user_id = $1 AND g.deleted_at IS NULL
           ORDER BY g.created_at ASC`,
          [userId],
        );
        return rows.map(mapGoal);
      },

      getGoal,

      async createGoal(g: { name: string; targetAmount: number; targetMonth?: string | null }): Promise<SavingsGoal> {
        const rows = await db.query<{ id: string }>(
          `INSERT INTO savings_goals (user_id, name, target_amount, target_month) VALUES ($1, $2, $3, $4::date) RETURNING id`,
          [userId, g.name, g.targetAmount, g.targetMonth ? `${g.targetMonth}-01` : null],
        );
        return (await getGoal(rows[0].id))!;
      },

      /** `targetMonth`: undefined keeps it, null clears it. */
      async updateGoal(
        id: string,
        p: { name?: string; targetAmount?: number; targetMonth?: string | null },
        now: Date,
      ): Promise<SavingsGoal | undefined> {
        const rows = await db.query<{ id: string }>(
          `UPDATE savings_goals SET
             name = COALESCE($3, name), target_amount = COALESCE($4::bigint, target_amount),
             target_month = CASE WHEN $6::boolean THEN $7::date ELSE target_month END,
             updated_at = $5
           WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL
           RETURNING id`,
          [userId, id, p.name ?? null, p.targetAmount ?? null, now, p.targetMonth !== undefined, p.targetMonth ? `${p.targetMonth}-01` : null],
        );
        return rows[0] ? getGoal(id) : undefined;
      },

      /** Soft-deletes the goal and its deposits together. */
      async softDeleteGoal(id: string, now: Date): Promise<boolean> {
        const rows = await db.query(
          `UPDATE savings_goals SET deleted_at = $3 WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL RETURNING id`,
          [userId, id, now],
        );
        if (!rows.length) return false;
        await db.query(
          `UPDATE savings_deposits SET deleted_at = $3 WHERE user_id = $1 AND goal_id = $2 AND deleted_at IS NULL`,
          [userId, id, now],
        );
        return true;
      },

      async listDeposits(goalId: string): Promise<SavingsDeposit[]> {
        const rows = await db.query<SavingsDeposit>(
          `SELECT ${DEP_COLS} FROM savings_deposits
           WHERE user_id = $1 AND goal_id = $2 AND deleted_at IS NULL
           ORDER BY occurred_on DESC, created_at DESC`,
          [userId, goalId],
        );
        return rows.map(mapDep);
      },

      /** Inserts only when the goal belongs to this user and is still live. */
      async createDeposit(goalId: string, d: { amount: number; occurredOn: string }): Promise<SavingsDeposit | undefined> {
        const rows = await db.query<SavingsDeposit>(
          `INSERT INTO savings_deposits (goal_id, user_id, amount, occurred_on)
           SELECT g.id, g.user_id, $3, $4 FROM savings_goals g
           WHERE g.id = $2 AND g.user_id = $1 AND g.deleted_at IS NULL
           RETURNING ${DEP_COLS}`,
          [userId, goalId, d.amount, d.occurredOn],
        );
        return rows[0] && mapDep(rows[0]);
      },

      async updateDeposit(id: string, p: { amount?: number; occurredOn?: string }, now: Date): Promise<SavingsDeposit | undefined> {
        const rows = await db.query<SavingsDeposit>(
          `UPDATE savings_deposits SET
             amount = COALESCE($3::bigint, amount), occurred_on = COALESCE($4::date, occurred_on), updated_at = $5
           WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL
           RETURNING ${DEP_COLS}`,
          [userId, id, p.amount ?? null, p.occurredOn ?? null, now],
        );
        return rows[0] && mapDep(rows[0]);
      },

      async softDeleteDeposit(id: string, now: Date): Promise<boolean> {
        const rows = await db.query(
          `UPDATE savings_deposits SET deleted_at = $3 WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL RETURNING id`,
          [userId, id, now],
        );
        return rows.length > 0;
      },
    };
  }
}
