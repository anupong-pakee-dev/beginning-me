import type { Db } from '../../shared/db.js';

export type EntryType = 'income' | 'expense';

export interface Entry {
  id: string;
  type: EntryType;
  name: string;
  amount: number; // satang
  occurredOn: string; // YYYY-MM-DD (CE)
  /** The note_me note attached to this entry, if any. */
  noteId: string | null;
  /** The to-do item in that note the entry was made from, if any. */
  /** The to-do items of that note this came from (one ticked item, or a ticked total). */
  noteItemIds: string[];
  /** Place in its month's list when arranged by hand; null = by date. */
  position: number | null;
  createdAt: string;
  updatedAt: string;
}

const COLS = `id, type, name, amount, occurred_on::text AS "occurredOn", note_id AS "noteId",
  note_item_ids AS "noteItemIds", position, created_at AS "createdAt", updated_at AS "updatedAt"`;

function map(r: Entry): Entry {
  return {
    ...r,
    amount: Number(r.amount),
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}

/**
 * Data access for `entries`. The only way in is `forUser(userId)`, so every query
 * is filtered by user_id at this layer — endpoints cannot forget it.
 */
export class LedgerRepo {
  constructor(private db: Db) {}

  forUser(userId: string) {
    const db = this.db;
    return {
      /**
       * Newest first. `arranged` puts the order made by hand first (only meaningful within one month);
       * entries added since then come before it, so they are easy to spot.
       */
      async list(range: { from: string; to: string }, type?: EntryType, arranged = false): Promise<Entry[]> {
        const rows = await db.query<Entry>(
          `SELECT ${COLS} FROM entries
           WHERE user_id = $1 AND deleted_at IS NULL AND occurred_on >= $2 AND occurred_on < $3
             AND ($4::text IS NULL OR type = $4::text)
           ORDER BY ${arranged ? 'position ASC NULLS FIRST, ' : ''}occurred_on DESC, created_at DESC`,
          [userId, range.from, range.to, type ?? null],
        );
        return rows.map(map);
      },

      async get(id: string): Promise<Entry | undefined> {
        const rows = await db.query<Entry>(
          `SELECT ${COLS} FROM entries WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL`,
          [userId, id],
        );
        return rows[0] && map(rows[0]);
      },

      async create(e: {
        type: EntryType;
        name: string;
        amount: number;
        occurredOn: string;
        noteId?: string | null;
        noteItemIds?: string[];
      }): Promise<Entry> {
        const rows = await db.query<Entry>(
          `INSERT INTO entries (user_id, type, name, amount, occurred_on, note_id, note_item_ids) VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING ${COLS}`,
          [userId, e.type, e.name, e.amount, e.occurredOn, e.noteId ?? null, e.noteItemIds ?? []],
        );
        return map(rows[0]);
      },

      /**
       * Copies entries into `month` in one statement, so either all of them land or none.
       * The day of the month stays (31 becomes the last day of a shorter month); notes are not copied.
       */
      async copyToMonth(ids: string[], month: string): Promise<Entry[]> {
        const rows = await db.query<Entry>(
          `INSERT INTO entries (user_id, type, name, amount, occurred_on)
           SELECT user_id, type, name, amount,
                  LEAST($3::date + (EXTRACT(DAY FROM occurred_on)::int - 1), ($3::date + interval '1 month' - interval '1 day')::date)
           FROM entries
           WHERE user_id = $1 AND deleted_at IS NULL AND id = ANY($2::uuid[])
           RETURNING ${COLS}`,
          [userId, ids, `${month}-01`],
        );
        return rows.map(map);
      },

      /** Saves the order of a month's entries; any not in `ids` go back to being placed by date. */
      async arrange(range: { from: string; to: string }, ids: string[]): Promise<void> {
        await db.query(
          `UPDATE entries SET position = array_position($4::uuid[], id)
           WHERE user_id = $1 AND deleted_at IS NULL AND occurred_on >= $2 AND occurred_on < $3`,
          [userId, range.from, range.to, ids],
        );
      },

      /** Attaches a note to an entry whose note is still `replaces` (null = none yet). */
      async attachNote(id: string, noteId: string, replaces: string | null, now: Date): Promise<Entry | undefined> {
        const rows = await db.query<Entry>(
          `UPDATE entries SET note_id = $3, updated_at = $4
           WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL AND note_id IS NOT DISTINCT FROM $5::text
           RETURNING ${COLS}`,
          [userId, id, noteId, now, replaces],
        );
        return rows[0] && map(rows[0]);
      },

      /** Entries attached to these notes, deleted ones included so the note can say so. */
      async byNotes(noteIds: string[]): Promise<(Entry & { deleted: boolean })[]> {
        if (!noteIds.length) return [];
        const rows = await db.query<Entry & { deleted: boolean }>(
          `SELECT ${COLS}, deleted_at IS NOT NULL AS deleted FROM entries
           WHERE user_id = $1 AND note_id = ANY($2::text[])
           ORDER BY occurred_on DESC, created_at DESC
           LIMIT 200`,
          [userId, noteIds],
        );
        return rows.map((r) => ({ ...map(r), deleted: !!r.deleted }));
      },

      async update(
        id: string,
        p: { type?: EntryType; name?: string; amount?: number; occurredOn?: string },
        now: Date,
      ): Promise<Entry | undefined> {
        const rows = await db.query<Entry>(
          `UPDATE entries SET
             type = COALESCE($3, type), name = COALESCE($4, name),
             amount = COALESCE($5::bigint, amount), occurred_on = COALESCE($6::date, occurred_on),
             -- A place in one month's list means nothing in another month.
             position = CASE WHEN date_trunc('month', COALESCE($6::date, occurred_on)) = date_trunc('month', occurred_on) THEN position END,
             updated_at = $7
           WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL
           RETURNING ${COLS}`,
          [userId, id, p.type ?? null, p.name ?? null, p.amount ?? null, p.occurredOn ?? null, now],
        );
        return rows[0] && map(rows[0]);
      },

      /** Soft delete: keeps the row so it can be restored. */
      async softDelete(id: string, now: Date): Promise<boolean> {
        const rows = await db.query(
          `UPDATE entries SET deleted_at = $3 WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL RETURNING id`,
          [userId, id, now],
        );
        return rows.length > 0;
      },

      async restore(id: string, now: Date): Promise<Entry | undefined> {
        const rows = await db.query<Entry>(
          `UPDATE entries SET deleted_at = NULL, updated_at = $3
           WHERE user_id = $1 AND id = $2 AND deleted_at IS NOT NULL
           RETURNING ${COLS}`,
          [userId, id, now],
        );
        return rows[0] && map(rows[0]);
      },

      /** Totals per month and type for [from, to). */
      async sumByMonth(range: { from: string; to: string }): Promise<{ month: string; type: EntryType; total: number }[]> {
        const rows = await db.query<{ month: string; type: EntryType; total: number }>(
          `SELECT to_char(occurred_on, 'YYYY-MM') AS month, type, SUM(amount)::bigint AS total
           FROM entries
           WHERE user_id = $1 AND deleted_at IS NULL AND occurred_on >= $2 AND occurred_on < $3
           GROUP BY 1, 2`,
          [userId, range.from, range.to],
        );
        return rows.map((r) => ({ ...r, total: Number(r.total) }));
      },
    };
  }
}
