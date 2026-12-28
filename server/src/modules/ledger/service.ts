import { AppError } from '../../shared/errors.js';
import type { EventBus } from '../../shared/events.js';
import { monthRange, todayInBangkok, type Clock } from '../../shared/time.js';
import type { Entry, EntryType, LedgerRepo } from './repo.js';

export interface MonthTotals {
  month: string;
  income: number;
  expense: number;
}

export class LedgerService {
  constructor(private d: { repo: LedgerRepo; events: EventBus; clock: Clock }) {}

  list(userId: string, range: { from: string; to: string }, type?: EntryType): Promise<Entry[]> {
    return this.d.repo.forUser(userId).list(range, type);
  }

  /** One month in the order the person sees it: arranged by hand if they did, otherwise by date. */
  listMonth(userId: string, month: string, type?: EntryType): Promise<Entry[]> {
    return this.d.repo.forUser(userId).list(monthRange(month), type, true);
  }

  /** Keeps this order for the month; no ids puts it back in date order. */
  arrange(userId: string, month: string, ids: string[]): Promise<void> {
    return this.d.repo.forUser(userId).arrange(monthRange(month), ids);
  }

  async create(
    userId: string,
    input: { type: EntryType; name: string; amount: number; occurredOn?: string; noteId?: string | null; noteItemIds?: string[] },
  ): Promise<Entry> {
    const entry = await this.d.repo.forUser(userId).create({
      ...input,
      occurredOn: input.occurredOn ?? todayInBangkok(this.d.clock.now()),
    });
    await this.created(userId, entry);
    return entry;
  }

  /** Copies the user's own entries into another month; ids that aren't theirs (or are deleted) are skipped. */
  async copyToMonth(userId: string, ids: string[], month: string): Promise<Entry[]> {
    const entries = await this.d.repo.forUser(userId).copyToMonth(ids, month);
    if (!entries.length) throw new AppError('NOT_FOUND');
    for (const e of entries) await this.created(userId, e);
    return entries;
  }

  private created(userId: string, entry: Entry) {
    return this.d.events.emit('entry.created', {
      userId,
      entryId: entry.id,
      type: entry.type,
      amount: entry.amount,
      occurredOn: entry.occurredOn,
    });
  }

  async update(
    userId: string,
    id: string,
    patch: { type?: EntryType; name?: string; amount?: number; occurredOn?: string },
  ): Promise<Entry> {
    const entry = await this.d.repo.forUser(userId).update(id, patch, this.d.clock.now());
    if (!entry) throw new AppError('NOT_FOUND');
    await this.d.events.emit('entry.updated', { userId, entryId: id });
    return entry;
  }

  get(userId: string, id: string): Promise<Entry | undefined> {
    return this.d.repo.forUser(userId).get(id);
  }

  async attachNote(userId: string, id: string, noteId: string, replaces: string | null): Promise<Entry> {
    const entry = await this.d.repo.forUser(userId).attachNote(id, noteId, replaces, this.d.clock.now());
    if (!entry) throw new AppError('NOTE_ALREADY_LINKED');
    await this.d.events.emit('entry.updated', { userId, entryId: id });
    return entry;
  }

  /** Entries attached to note_me notes (for the note's "budget" panel). */
  byNotes(userId: string, noteIds: string[]) {
    return this.d.repo.forUser(userId).byNotes(noteIds);
  }

  async remove(userId: string, id: string): Promise<void> {
    const ok = await this.d.repo.forUser(userId).softDelete(id, this.d.clock.now());
    if (!ok) throw new AppError('NOT_FOUND');
    await this.d.events.emit('entry.deleted', { userId, entryId: id });
  }

  /** Undoes a delete: the entry comes back as it was, in the same place. */
  async restore(userId: string, id: string): Promise<Entry> {
    const entry = await this.d.repo.forUser(userId).restore(id, this.d.clock.now());
    if (!entry) throw new AppError('NOT_FOUND');
    await this.created(userId, entry);
    return entry;
  }

  /** Public interface for the reports module: income/expense totals per month in [from, to). */
  async totalsByMonth(userId: string, range: { from: string; to: string }): Promise<Map<string, MonthTotals>> {
    const rows = await this.d.repo.forUser(userId).sumByMonth(range);
    const out = new Map<string, MonthTotals>();
    for (const r of rows) {
      const t = out.get(r.month) ?? { month: r.month, income: 0, expense: 0 };
      t[r.type] += r.total;
      out.set(r.month, t);
    }
    return out;
  }
}
