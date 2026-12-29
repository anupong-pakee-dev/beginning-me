import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { requireUser } from '../../shared/http.js';
import { amountSchema, entryNameSchema, idsSchema, isoDateSchema, monthSchema, parse, UUID_RE } from '../../shared/validation.js';
import type { SavingsService } from './service.js';
import { assertReplaceable, type NotesGateway } from '../ledger/routes.js';
import type { Locale } from '../../shared/i18n.js';

const DATE_LOCALE: Record<Locale, string> = { th: 'th-TH-u-ca-buddhist', en: 'en-GB', ja: 'ja-JP' };
const SAVE_WORD: Record<Locale, string> = { th: 'ออม', en: 'Save', ja: '貯金' };
const TITLE_WORD: Record<Locale, string> = { th: 'ออม', en: 'Savings', ja: '貯金' };

/** "ออม ธ.ค. 2569 · ฿10,000.00" — the month in the person's calendar, the amount with its ฿ sign first. */
export function todoItemText(locale: Locale, month: string, amount: number): string {
  const [y, m] = month.split('-').map(Number);
  const when = new Intl.DateTimeFormat(DATE_LOCALE[locale], {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
  const baht = `฿${(amount / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `${SAVE_WORD[locale]} ${when} · ${baht}`;
}

function idParam(params: unknown): string {
  const id = (params as { id?: string }).id ?? '';
  if (!UUID_RE.test(id)) throw new AppError('NOT_FOUND');
  return id;
}

export function savingsRoutes(deps: { savings: SavingsService; notes?: NotesGateway }): FastifyPluginAsync {
  const { savings, notes } = deps;
  return async (app) => {
    /** Makes the goal's monthly plan into a to-do list in note_me (single sign-on only). */
    app.post('/goals/:id/todo', async (req, reply) => {
      const { user } = requireUser(req);
      if (!notes || !req.ssoSessionId) throw new AppError('NOTES_LINK_UNAVAILABLE');
      const id = idParam(req.params);
      const { goal, months } = await savings.todoPlan(user.id, id);
      await assertReplaceable(notes, req.ssoSessionId, goal.noteId);
      const noteId = await notes.create(req.ssoSessionId, {
        title: `${TITLE_WORD[user.locale]}: ${goal.name}`,
        body: '',
        items: months.map((m) => todoItemText(user.locale, m.month, m.amount)),
      });
      return reply.code(201).send({ goal: await savings.attachTodo(user.id, id, noteId, goal.noteId) });
    });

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

    // All goals in their new order; an empty list goes back to the original order.
    app.put('/goals/order', async (req) => {
      const { user } = requireUser(req);
      await savings.arrangeGoals(user.id, parse(z.strictObject({ ids: idsSchema }), req.body).ids);
      return { ok: true };
    });

    app.post('/goals/:id/restore', async (req) => {
      const { user } = requireUser(req);
      return { goal: await savings.restoreGoal(user.id, idParam(req.params)) };
    });

    app.put('/goals/:id/deposits/order', async (req) => {
      const { user } = requireUser(req);
      const id = idParam(req.params);
      await savings.arrangeDeposits(user.id, id, parse(z.strictObject({ ids: idsSchema }), req.body).ids);
      return { ok: true };
    });

    app.post('/deposits/:id/restore', async (req) => {
      const { user } = requireUser(req);
      return savings.restoreDeposit(user.id, idParam(req.params));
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
