import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { requireUser } from '../../shared/http.js';
import { currentMonth, monthRange, type Clock } from '../../shared/time.js';
import {
  amountSchema,
  entryNameSchema,
  entryTypeSchema,
  isoDateSchema,
  monthSchema,
  parse,
} from '../../shared/validation.js';
import type { LedgerService } from './service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function entryId(params: unknown): string {
  const id = (params as { id?: string }).id ?? '';
  if (!UUID_RE.test(id)) throw new AppError('NOT_FOUND');
  return id;
}

export function ledgerRoutes(deps: { ledger: LedgerService; clock: Clock }): FastifyPluginAsync {
  const { ledger, clock } = deps;
  return async (app) => {
    app.get('/entries', async (req) => {
      const { user } = requireUser(req);
      const q = parse(
        z.object({ month: monthSchema.optional(), type: z.union([entryTypeSchema, z.literal('')]).optional() }),
        req.query,
      );
      const month = q.month ?? currentMonth(clock.now());
      const entries = await ledger.list(user.id, monthRange(month), q.type || undefined);
      return { month, entries };
    });

    app.post('/entries', async (req, reply) => {
      const { user } = requireUser(req);
      const body = parse(
        z.object({
          type: entryTypeSchema,
          name: entryNameSchema,
          amount: amountSchema,
          occurred_on: isoDateSchema.optional(),
        }),
        req.body,
      );
      const entry = await ledger.create(user.id, {
        type: body.type,
        name: body.name,
        amount: body.amount,
        occurredOn: body.occurred_on,
      });
      return reply.code(201).send({ entry });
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
        }),
        req.body,
      );
      const entry = await ledger.update(user.id, id, {
        type: body.type,
        name: body.name,
        amount: body.amount,
        occurredOn: body.occurred_on,
      });
      return { entry };
    });

    app.delete('/entries/:id', async (req) => {
      const { user } = requireUser(req);
      await ledger.remove(user.id, entryId(req.params));
      return { ok: true };
    });
  };
}
