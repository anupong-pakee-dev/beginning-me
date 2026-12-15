import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { amountSchema, entryNameSchema, entryTypeSchema, isoDateSchema, parse } from '../../shared/validation.js';
import type { AuthService } from '../auth/service.js';
import type { LedgerService } from '../ledger/service.js';

/**
 * Calls from note_me's server (never a browser): it proves itself with the client secret
 * both apps already share for single sign-on, and names the person by their note_me
 * account id. No cookies are involved, so the CSRF check does not apply here.
 */
export const PARTNER_PREFIX = '/api/v1/partner';

const NOTE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const noteIdSchema = z.string({ error: 'FIELD_INVALID' }).regex(NOTE_ID_RE, { error: 'FIELD_INVALID' });
const subjectSchema = z.string({ error: 'FIELD_INVALID' }).min(1).max(100);

const digest = (s: string) => createHash('sha256').update(s).digest();

export function partnerRoutes(deps: {
  ledger: LedgerService;
  auth: AuthService;
  clientId: string;
  secret: string;
}): FastifyPluginAsync {
  const { ledger, auth } = deps;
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
      });
      return reply.code(201).send({ entry });
    });

    /** What is attached to these notes, with current amounts (deleted entries say so). */
    app.post('/entries/by-notes', async (req) => {
      const body = parse(z.object({ subject: subjectSchema, note_ids: z.array(noteIdSchema).max(100) }), req.body);
      const userId = await userFor(body.subject);
      return { entries: await ledger.byNotes(userId, body.note_ids) };
    });
  };
}
