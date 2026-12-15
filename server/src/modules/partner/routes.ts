import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { amountSchema, entryNameSchema, entryTypeSchema, isoDateSchema, parse } from '../../shared/validation.js';
import type { AuthService } from '../auth/service.js';
import type { LedgerService } from '../ledger/service.js';
import type { SavingsService } from '../savings/service.js';

/**
 * Calls from note_me's server (never a browser): it proves itself with the client secret
 * both apps already share for single sign-on, and names the person by their note_me
 * account id. No cookies are involved, so the CSRF check does not apply here.
 */
export const PARTNER_PREFIX = '/api/v1/partner';

const NOTE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const noteIdSchema = z.string({ error: 'FIELD_INVALID' }).regex(NOTE_ID_RE, { error: 'FIELD_INVALID' });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const goalIdSchema = z.string({ error: 'FIELD_INVALID' }).regex(UUID_RE, { error: 'FIELD_INVALID' });
const subjectSchema = z.string({ error: 'FIELD_INVALID' }).min(1).max(100);

const digest = (s: string) => createHash('sha256').update(s).digest();

export function partnerRoutes(deps: {
  ledger: LedgerService;
  savings: SavingsService;
  auth: AuthService;
  clientId: string;
  secret: string;
}): FastifyPluginAsync {
  const { ledger, savings, auth } = deps;
  const expected = digest(deps.secret);

  function verify(req: FastifyRequest): void {
    const header = String(req.headers.authorization ?? '');
    const given = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (req.headers['x-client-id'] !== deps.clientId || !timingSafeEqual(digest(given), expected)) {
      throw new AppError('PARTNER_INVALID');
    }
  }

  async function userFor(subject: string): Promise<string> {
    const id = await auth.userIdForSsoSubject(subject);
    if (!id) throw new AppError('PARTNER_USER_UNKNOWN');
    return id;
  }

  return async (app) => {
    app.addHook('onRequest', async (req) => verify(req));

    /** A note in note_me becomes an income/expense entry here (the note is attached to it). */
    app.post('/entries', async (req, reply) => {
      const body = parse(
        z.object({
          subject: subjectSchema,
          note_id: noteIdSchema,
          note_item_ids: z.array(noteIdSchema).max(120).optional(),
          type: entryTypeSchema,
          name: entryNameSchema,
          amount: amountSchema,
          occurred_on: isoDateSchema.optional(),
        }),
        req.body,
      );
      const userId = await userFor(body.subject);
      const entry = await ledger.create(userId, {
        type: body.type,
        name: body.name,
        amount: body.amount,
        occurredOn: body.occurred_on,
        noteId: body.note_id,
        noteItemIds: body.note_item_ids,
      });
      return reply.code(201).send({ entry });
    });

    /**
     * Everything attached to these notes, with current amounts: entries and deposits
     * (deleted ones say so), and goals whose monthly to-do list a note is.
     */
    app.post('/entries/by-notes', async (req) => {
      const body = parse(z.object({ subject: subjectSchema, note_ids: z.array(noteIdSchema).max(100) }), req.body);
      const userId = await userFor(body.subject);
      const [entries, linked] = await Promise.all([ledger.byNotes(userId, body.note_ids), savings.byNotes(userId, body.note_ids)]);
      return { entries, ...linked };
    });

    /** The person's savings goals, to pick one in a note. */
    app.post('/savings/goals', async (req) => {
      const body = parse(z.object({ subject: subjectSchema }), req.body);
      const { goals } = await savings.overview(await userFor(body.subject));
      return { goals };
    });

    /** Money put into a goal from a note (or one of its to-do items). */
    app.post('/savings/deposits', async (req, reply) => {
      const body = parse(
        z.object({
          subject: subjectSchema,
          goal_id: goalIdSchema,
          note_id: noteIdSchema,
          note_item_ids: z.array(noteIdSchema).max(120).optional(),
          amount: amountSchema,
          occurred_on: isoDateSchema.optional(),
        }),
        req.body,
      );
      const res = await savings.deposit(await userFor(body.subject), body.goal_id, {
        amount: body.amount,
        occurredOn: body.occurred_on,
        noteId: body.note_id,
        noteItemIds: body.note_item_ids,
      });
      return reply.code(201).send(res);
    });
  };
}
