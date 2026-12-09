import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../../shared/http.js';
import { currentMonth, type Clock } from '../../shared/time.js';
import { monthSchema, parse } from '../../shared/validation.js';
import type { ReportsService } from './service.js';

export function reportsRoutes(deps: { reports: ReportsService; clock: Clock }): FastifyPluginAsync {
  const { reports, clock } = deps;
  return async (app) => {
    app.get('/summary', async (req) => {
      const { user } = requireUser(req);
      const q = parse(z.object({ month: monthSchema.optional() }), req.query);
      return reports.summary(user.id, q.month ?? currentMonth(clock.now()));
    });

    app.get('/monthly', async (req) => {
      const { user } = requireUser(req);
      const q = parse(
        z.object({
          months: z.enum(['6', '12'], { error: 'FIELD_INVALID' }).optional(),
          end: monthSchema.optional(),
        }),
        req.query,
      );
      const months = Number(q.months ?? 6);
      return { months: await reports.monthly(user.id, months, q.end ?? currentMonth(clock.now())) };
    });
  };
}
