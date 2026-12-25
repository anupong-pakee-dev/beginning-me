import { afterEach, describe, expect, it } from 'vitest';
import type { SsoClient } from '../src/modules/auth/sso.js';
import { Agent, registered, setup, type TestCtx } from './helpers.js';

let ctx: TestCtx;
afterEach(async () => {
  await ctx?.close();
});

const DAY = 86_400_000;

describe('demo mode', () => {
  it('is off by default', async () => {
    ctx = await setup();
    const a = new Agent(ctx.app);
    expect((await a.get('/auth/config')).body.demo).toBe(false);
    expect((await a.post('/auth/demo')).status).toBe(404);
  });

  it('is off when people sign in through note_me', async () => {
    ctx = await setup({ demo: true, sso: {} as SsoClient });
    const a = new Agent(ctx.app);
    expect((await a.get('/auth/config')).body.demo).toBe(false);
    expect((await a.post('/auth/demo')).status).toBe(404);
  });

  it('signs in to a new account with sample data and nothing in the future', async () => {
    ctx = await setup({ demo: true });
    const a = new Agent(ctx.app);
    expect((await a.get('/auth/config')).body.demo).toBe(true);
    const res = await a.post('/auth/demo', { locale: 'en' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ locale: 'en', emailVerified: true, settings: { demo: true } });

    const { months } = (await a.get('/reports/monthly?months=6')).body;
    expect(months).toHaveLength(6);
    for (const m of months) expect(m.income).toBeGreaterThan(0);
    const { entries } = (await a.get('/entries?month=2026-12')).body;
    expect(entries.map((e: any) => e.name)).toContain('Salary');
    for (const e of entries) expect(e.occurredOn <= '2026-12-09').toBe(true);
    expect((await a.get('/savings/goals')).body.goals).toHaveLength(2);
    expect(ctx.mail.sent).toHaveLength(0);
  });

  it('gives every visitor a separate account', async () => {
    ctx = await setup({ demo: true });
    const [a, b] = [new Agent(ctx.app), new Agent(ctx.app)];
    await a.post('/auth/demo');
    await b.post('/auth/demo');
    const before = (await b.get('/entries?month=2026-12')).body.entries.length;
    const mine = (await a.get('/entries?month=2026-12')).body.entries;
    expect((await b.del(`/entries/${mine[0].id}`)).status).toBe(404);
    await a.del(`/entries/${mine[0].id}`);
    expect((await b.get('/entries?month=2026-12')).body.entries).toHaveLength(before);
  });

  it('ends after 7 days, deletes only old trial accounts', async () => {
    ctx = await setup({ demo: true });
    await registered(ctx.app, 'real@example.com');
    const old = new Agent(ctx.app);
    await old.post('/auth/demo');
    ctx.clock.advance(7 * DAY + 1000);
    expect((await old.get('/account/me')).status).toBe(401);
    await new Agent(ctx.app).post('/auth/demo');
    const users = await ctx.db.query<{ email: string }>('SELECT email FROM users');
    expect(users).toHaveLength(2);
    expect(users.map((u) => u.email)).toContain('real@example.com');
  });

  it('is rate limited per address', async () => {
    ctx = await setup({ demo: true, rateLimit: true });
    const a = new Agent(ctx.app);
    for (let i = 0; i < 10; i++) expect((await a.post('/auth/demo')).status).toBe(201);
    expect((await a.post('/auth/demo')).status).toBe(429);
  });
});
