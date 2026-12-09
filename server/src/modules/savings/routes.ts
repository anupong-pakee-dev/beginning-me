import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { requireUser } from '../../shared/http.js';
import { amountSchema, entryNameSchema, isoDateSchema, monthSchema, parse } from '../../shared/validation.js';
import type { SavingsService } from './service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idParam(params: unknown): string {
  const id = (params as { id?: string }).id ?? '';
  if (!UUID_RE.test(id)) throw new AppError('NOT_FOUND');
  return id;
}

export function savingsRoutes(deps: { savings: SavingsService }): FastifyPluginAsync {
  const { savings } = deps;
  return async (app) => {
    app.get('/goals', async (req) => {
      const { user } = requireUser(req);
      return savings.overview(user.id);
    });

    app.post('/goals', async (req, reply) => {
      const { user } = requireUser(req);
      const body = parse(
        z.object({ name: entryNameSchema, target_amount: amountSchema, target_month: monthSchema.nullable().optional() }),
        req.body,
      );
      const goal = await savings.createGoal(user.id, {
        name: body.name,
        targetAmount: body.target_amount,
        targetMonth: body.target_month,
      });
      return reply.code(201).send({ goal });
    });

    app.patch('/goals/:id', async (req) => {
      const { user } = requireUser(req);
      const id = idParam(req.params);
      const body = parse(
        z.strictObject({
          name: entryNameSchema.optional(),
          target_amount: amountSchema.optional(),
          target_month: monthSchema.nullable().optional(),
        }),
        req.body,
      );
      const goal = await savings.updateGoal(user.id, id, {
        name: body.name,
        targetAmount: body.target_amount,
        targetMonth: body.target_month,
      });
      return { goal };
    });

    app.delete('/goals/:id', async (req) => {
      const { user } = requireUser(req);
      await savings.removeGoal(user.id, idParam(req.params));
      return { ok: true };
    });

    app.get('/goals/:id/deposits', async (req) => {
      const { user } = requireUser(req);
      return savings.deposits(user.id, idParam(req.params));
    });

    app.post('/goals/:id/deposits', async (req, reply) => {
      const { user } = requireUser(req);
      const id = idParam(req.params);
      const body = parse(z.object({ amount: amountSchema, occurred_on: isoDateSchema.optional() }), req.body);
      const res = await savings.deposit(user.id, id, { amount: body.amount, occurredOn: body.occurred_on });
      return reply.code(201).send(res);
    });

    app.patch('/deposits/:id', async (req) => {
      const { user } = requireUser(req);
      const id = idParam(req.params);
      const body = parse(
        z.strictObject({ amount: amountSchema.optional(), occurred_on: isoDateSchema.optional() }),
        req.body,
      );
      return savings.updateDeposit(user.id, id, { amount: body.amount, occurredOn: body.occurred_on });
    });

    app.delete('/deposits/:id', async (req) => {
      const { user } = requireUser(req);
      await savings.removeDeposit(user.id, idParam(req.params));
      return { ok: true };
    });
  };
}
