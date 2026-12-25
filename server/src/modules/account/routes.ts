import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { FeatureFlags } from '../../shared/featureFlags.js';
import { AppError } from '../../shared/errors.js';
import { requireUser } from '../../shared/http.js';
import type { RateLimiter } from '../../shared/rateLimit.js';
import { localeSchema, parse, passwordSchema } from '../../shared/validation.js';
import type { AuthService } from '../auth/service.js';

/** Account settings. Talks to user data only through AuthService. */
export function accountRoutes(deps: { auth: AuthService; limiter: RateLimiter; flags: FeatureFlags }): FastifyPluginAsync {
  const { auth, limiter, flags } = deps;
  return async (app) => {
    app.get('/me', async (req) => {
      const { user } = requireUser(req);
      return { user: await auth.getUser(user.id), features: flags.enabledFor(user.id) };
    });

    app.patch('/settings', async (req) => {
      const { user } = requireUser(req);
      const body = parse(z.strictObject({ locale: localeSchema.optional() }), req.body);
      const updated = body.locale ? await auth.updateLocale(user.id, body.locale) : await auth.getUser(user.id);
      return { user: updated };
    });

    app.post('/change-password', async (req) => {
      const { user, sessionId } = requireUser(req);
      if (auth.ssoEnabled) throw new AppError('AUTH_SSO_ONLY'); // the password lives at note_me
      await limiter.hit(`change-password:${user.id}`, 10, 15 * 60_000);
      const body = parse(
        z.object({
          currentPassword: z.string({ error: 'FIELD_REQUIRED' }).min(1, { error: 'FIELD_REQUIRED' }).max(200),
          newPassword: passwordSchema,
        }),
        req.body,
      );
      await auth.changePassword(user.id, sessionId, body.currentPassword, body.newPassword);
      return { ok: true };
    });
  };
}
