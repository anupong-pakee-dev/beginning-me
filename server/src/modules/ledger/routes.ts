import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { requireUser } from '../../shared/http.js';
import { addDays, currentMonth, daysBetween, type Clock } from '../../shared/time.js';
import {
  amountSchema,
  entryNameSchema,
  entryTypeSchema,
  idsSchema,
  isoDateSchema,
  monthSchema,
  parse,
  UUID_RE,
} from '../../shared/validation.js';
import type { LedgerService } from './service.js';
import type { NewNote } from '../auth/sso.js';

/** Makes notes in note_me (present only when signing in through note_me). */
export interface NotesGateway {
  create(ssoSessionId: string, note: NewNote): Promise<string>;
  /** The ones of these that can still be opened (not deleted, not in the trash). */
  live(ssoSessionId: string, noteIds: string[]): Promise<string[]>;
}

/** A record keeps its note, unless that note was deleted in note_me: then a new one may take its place. */
export async function assertReplaceable(notes: NotesGateway | undefined, ssoSessionId: string | null | undefined, noteId: string | null): Promise<void> {
  if (!noteId) return;
  if (!notes || !ssoSessionId) throw new AppError('NOTES_LINK_UNAVAILABLE');
  if ((await notes.live(ssoSessionId, [noteId])).includes(noteId)) throw new AppError('NOTE_ALREADY_LINKED');
}

const noteIdSchema = z.string({ error: 'FIELD_INVALID' }).regex(/^[A-Za-z0-9_-]{1,64}$/, { error: 'FIELD_INVALID' });
const noteSchema = z.object({ body: z.string({ error: 'FIELD_INVALID' }).max(10_000, { error: 'FIELD_INVALID' }) }).optional();

/** Longest span one request may list (a leap year). */
const MAX_RANGE_DAYS = 366;

function entryId(params: unknown): string {
  const id = (params as { id?: string }).id ?? '';
  if (!UUID_RE.test(id)) throw new AppError('NOT_FOUND');
  return id;
}

export function ledgerRoutes(deps: { ledger: LedgerService; clock: Clock; notes?: NotesGateway }): FastifyPluginAsync {
  const { ledger, clock, notes } = deps;

  /** New note in note_me for an entry: titled like the entry, with the person's details as the body. */
  async function makeNote(ssoSessionId: string | null | undefined, title: string, body: string): Promise<string> {
    if (!notes || !ssoSessionId) throw new AppError('NOTES_LINK_UNAVAILABLE');
    return notes.create(ssoSessionId, { title, body: body.trim() });
  }

  return async (app) => {
    app.get('/entries', async (req) => {
      const { user } = requireUser(req);
      const q = parse(
        z.object({
          month: monthSchema.optional(),
          from: isoDateSchema.optional(),
          to: isoDateSchema.optional(),
          type: z.union([entryTypeSchema, z.literal('')]).optional(),
        }),
        req.query,
      );
      // ?from&to (both days included) lists any span, e.g. for an export; otherwise one month.
      if (q.from || q.to) {
        if (!q.from || !q.to) throw new AppError('VALIDATION_FAILED', { [q.from ? 'to' : 'from']: { code: 'FIELD_REQUIRED' } });
        const days = daysBetween(q.from, q.to) + 1;
        if (days < 1 || days > MAX_RANGE_DAYS) throw new AppError('VALIDATION_FAILED', { to: { code: 'FIELD_DATE' } });
        const entries = await ledger.list(user.id, { from: q.from, to: addDays(q.to, 1) }, q.type || undefined);
        return { from: q.from, to: q.to, entries };
      }
      const month = q.month ?? currentMonth(clock.now());
      const entries = await ledger.listMonth(user.id, month, q.type || undefined);
      return { month, entries };
    });

    /** Which attached notes can still be opened, so pages don't link to deleted ones. */
    app.post('/notes/live', async (req) => {
      requireUser(req);
      const body = parse(z.strictObject({ note_ids: z.array(noteIdSchema).max(200, { error: 'FIELD_INVALID' }) }), req.body);
      if (!notes || !req.ssoSessionId) throw new AppError('NOTES_LINK_UNAVAILABLE');
      return { note_ids: body.note_ids.length ? await notes.live(req.ssoSessionId, body.note_ids) : [] };
    });

    app.post('/entries', async (req, reply) => {
      const { user } = requireUser(req);
      const body = parse(
        z.object({
          type: entryTypeSchema,
          name: entryNameSchema,
          amount: amountSchema,
          occurred_on: isoDateSchema.optional(),
          note: noteSchema,
        }),
        req.body,
      );
      // The note first: if note_me can't be reached, nothing is saved and the person can retry.
      const noteId = body.note ? await makeNote(req.ssoSessionId, body.name, body.note.body) : null;
      const entry = await ledger.create(user.id, {
        type: body.type,
        name: body.name,
        amount: body.amount,
        occurredOn: body.occurred_on,
        noteId,
      });
      return reply.code(201).send({ entry });
    });

    app.post('/entries/copy', async (req, reply) => {
      const { user } = requireUser(req);
      const body = parse(z.strictObject({ ids: idsSchema.min(1, { error: 'FIELD_INVALID' }), month: monthSchema }), req.body);
      return reply.code(201).send({ entries: await ledger.copyToMonth(user.id, body.ids, body.month) });
    });

    // The whole month's ids in their new order; an empty list goes back to date order.
    app.put('/entries/order', async (req) => {
      const { user } = requireUser(req);
      const body = parse(z.strictObject({ month: monthSchema, ids: idsSchema }), req.body);
      await ledger.arrange(user.id, body.month, body.ids);
      return { ok: true };
    });

    app.post('/entries/:id/restore', async (req) => {
      const { user } = requireUser(req);
      return { entry: await ledger.restore(user.id, entryId(req.params)) };
    });

    app.patch('/entries/:id', async (req) => {
      const { user } = requireUser(req);
      const id = entryId(req.params);
      const body = parse(
        z.strictObject({
          type: entryTypeSchema.optional(),
          name: entryNameSchema.optional(),
          amount: amountSchema.optional(),
          occurred_on: isoDateSchema.optional(),
          note: noteSchema,
        }),
        req.body,
      );
      let entry = await ledger.update(user.id, id, {
        type: body.type,
        name: body.name,
        amount: body.amount,
        occurredOn: body.occurred_on,
      });
      if (body.note) {
        const old = entry.noteId;
        await assertReplaceable(notes, req.ssoSessionId, old);
        entry = await ledger.attachNote(user.id, id, await makeNote(req.ssoSessionId, entry.name, body.note.body), old);
      }
      return { entry };
    });

    app.delete('/entries/:id', async (req) => {
      const { user } = requireUser(req);
      await ledger.remove(user.id, entryId(req.params));
      return { ok: true };
    });
  };
}
