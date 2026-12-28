import type { Db } from '../../shared/db.js';

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number; // satang
  targetMonth: string | null; // 'YYYY-MM' (CE), the month the user wants to reach the goal by
  saved: number; // satang, SUM of live deposits
  /** The monthly to-do note made for this goal in note_me, if any. */
  noteId: string | null;
  /** Place among the goals when arranged by hand; null = by age. */
  position: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsDeposit {
  id: string;
  goalId: string;
  amount: number; // satang
  occurredOn: string; // YYYY-MM-DD (CE)
  /** The note_me note (and to-do item) this deposit was made from, if any. */
  noteId: string | null;
  /** The to-do items of that note this came from (one ticked item, or a ticked total). */
  noteItemIds: string[];
  /** Place within its day when arranged by hand; null = by time added. */
  position: number | null;
  createdAt: string;
  updatedAt: string;
}

/** A deposit made from a note, as that note shows it. */
export interface NoteDeposit extends SavingsDeposit {
  goalName: string;
  deleted: boolean;
}

const GOAL_COLS = `g.id, g.name, g.target_amount AS "targetAmount", to_char(g.target_month, 'YYYY-MM') AS "targetMonth",
  COALESCE((SELECT SUM(d.amount) FROM savings_deposits d WHERE d.goal_id = g.id AND d.deleted_at IS NULL), 0)::bigint AS saved,
  g.note_id AS "noteId", g.position, g.created_at AS "createdAt", g.updated_at AS "updatedAt"`;

const DEP_COLS = `id, goal_id AS "goalId", amount, occurred_on::text AS "occurredOn",
  note_id AS "noteId", note_item_ids AS "noteItemIds", position, created_at AS "createdAt", updated_at AS "updatedAt"`;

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
           ORDER BY g.position ASC NULLS LAST, g.created_at ASC`,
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

      /** Brings back a deleted goal with the deposits that went with it (not ones deleted before). */
      async restoreGoal(id: string, now: Date): Promise<SavingsGoal | undefined> {
        const rows = await db.query<{ id: string }>(
          `WITH old AS (
             SELECT id, deleted_at FROM savings_goals WHERE user_id = $1 AND id = $2 AND deleted_at IS NOT NULL
           ), d AS (
             UPDATE savings_deposits x SET deleted_at = NULL FROM old
             WHERE x.user_id = $1 AND x.goal_id = old.id AND x.deleted_at = old.deleted_at
           )
           UPDATE savings_goals g SET deleted_at = NULL, updated_at = $3 FROM old WHERE g.id = old.id
           RETURNING g.id`,
          [userId, id, now],
        );
        return rows[0] && getGoal(id);
      },

      /** Saves the order of the goals; any not in `ids` go back to being placed by age. */
      async arrangeGoals(ids: string[]): Promise<void> {
        await db.query(`UPDATE savings_goals SET position = array_position($2::uuid[], id) WHERE user_id = $1 AND deleted_at IS NULL`, [userId, ids]);
      },

      async arrangeDeposits(goalId: string, ids: string[]): Promise<void> {
        await db.query(
          `UPDATE savings_deposits SET position = array_position($3::uuid[], id) WHERE user_id = $1 AND goal_id = $2 AND deleted_at IS NULL`,
          [userId, goalId, ids],
        );
      },

      async listDeposits(goalId: string): Promise<SavingsDeposit[]> {
        const rows = await db.query<SavingsDeposit>(
          `SELECT ${DEP_COLS} FROM savings_deposits
           WHERE user_id = $1 AND goal_id = $2 AND deleted_at IS NULL
           ORDER BY occurred_on DESC, position ASC NULLS FIRST, created_at DESC`,
          [userId, goalId],
        );
        return rows.map(mapDep);
      },

      /** Inserts only when the goal belongs to this user and is still live. */
      async createDeposit(
        goalId: string,
        d: { amount: number; occurredOn: string; noteId?: string | null; noteItemIds?: string[] },
      ): Promise<SavingsDeposit | undefined> {
        const rows = await db.query<SavingsDeposit>(
          `INSERT INTO savings_deposits (goal_id, user_id, amount, occurred_on, note_id, note_item_ids)
           SELECT g.id, g.user_id, $3, $4, $5, $6 FROM savings_goals g
           WHERE g.id = $2 AND g.user_id = $1 AND g.deleted_at IS NULL
           RETURNING ${DEP_COLS}`,
          [userId, goalId, d.amount, d.occurredOn, d.noteId ?? null, d.noteItemIds ?? []],
        );
        return rows[0] && mapDep(rows[0]);
      },

      /** Links a goal to its to-do note in note_me, while its note is still `replaces` (null = none yet). */
      async setGoalNote(id: string, noteId: string, replaces: string | null, now: Date): Promise<boolean> {
        const rows = await db.query(
          `UPDATE savings_goals SET note_id = $3, updated_at = $4
           WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL AND note_id IS NOT DISTINCT FROM $5::text RETURNING id`,
          [userId, id, noteId, now, replaces],
        );
        return rows.length > 0;
      },

      /** Deposits made from these notes, deleted ones (or ones of a deleted goal) included. */
      async depositsByNotes(noteIds: string[]): Promise<NoteDeposit[]> {
        if (!noteIds.length) return [];
        const rows = await db.query<NoteDeposit>(
          `SELECT d.id, d.goal_id AS "goalId", d.amount, d.occurred_on::text AS "occurredOn",
             d.note_id AS "noteId", d.note_item_ids AS "noteItemIds", d.position, d.created_at AS "createdAt", d.updated_at AS "updatedAt",
             g.name AS "goalName", (d.deleted_at IS NOT NULL OR g.deleted_at IS NOT NULL) AS deleted
           FROM savings_deposits d JOIN savings_goals g ON g.id = d.goal_id
           WHERE d.user_id = $1 AND d.note_id = ANY($2::text[])
           ORDER BY d.occurred_on DESC, d.created_at DESC
           LIMIT 200`,
          [userId, noteIds],
        );
        return rows.map((r) => ({ ...mapDep(r), goalName: r.goalName, deleted: !!r.deleted }));
      },

      /** Live goals whose to-do note is one of these. */
      async goalsByNotes(noteIds: string[]): Promise<SavingsGoal[]> {
        if (!noteIds.length) return [];
        const rows = await db.query<SavingsGoal>(
          `SELECT ${GOAL_COLS} FROM savings_goals g
           WHERE g.user_id = $1 AND g.deleted_at IS NULL AND g.note_id = ANY($2::text[])`,
          [userId, noteIds],
        );
        return rows.map(mapGoal);
      },

      async updateDeposit(id: string, p: { amount?: number; occurredOn?: string }, now: Date): Promise<SavingsDeposit | undefined> {
        const rows = await db.query<SavingsDeposit>(
          `UPDATE savings_deposits SET
             amount = COALESCE($3::bigint, amount), occurred_on = COALESCE($4::date, occurred_on), updated_at = $5,
             position = CASE WHEN COALESCE($4::date, occurred_on) = occurred_on THEN position END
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

      /** Only while its goal is still there. */
      async restoreDeposit(id: string, now: Date): Promise<SavingsDeposit | undefined> {
        const rows = await db.query<SavingsDeposit>(
          `UPDATE savings_deposits SET deleted_at = NULL, updated_at = $3
           WHERE user_id = $1 AND id = $2 AND deleted_at IS NOT NULL
             AND EXISTS (SELECT 1 FROM savings_goals g WHERE g.id = goal_id AND g.deleted_at IS NULL)
           RETURNING ${DEP_COLS}`,
          [userId, id, now],
        );
        return rows[0] && mapDep(rows[0]);
      },
    };
  }
}
