import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { monthlyPlan } from '../src/modules/savings/service.js';
import { Agent, registered, setup, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeEach(async () => {
  ctx = await setup();
});
afterEach(async () => {
  await ctx.close();
});

describe('savings', () => {
  it('requires login', async () => {
    const res = await new Agent(ctx.app).get('/savings/goals');
    expect(res.status).toBe(401);
  });

  it('creates a goal with only a name and a target', async () => {
    const a = await registered(ctx.app);
    const res = await a.post('/savings/goals', { name: 'เที่ยวญี่ปุ่น', target_amount: 5_000_000 });
    expect(res.status).toBe(201);
    expect(res.body.goal).toMatchObject({ name: 'เที่ยวญี่ปุ่น', targetAmount: 5_000_000, saved: 0, progress: 0 });

    const list = await a.get('/savings/goals');
    expect(list.body.goals).toHaveLength(1);
    expect(list.body.totals).toEqual({ target: 5_000_000, saved: 0, progress: 0, perMonth: 0 });
    expect(list.body.goals[0]).toMatchObject({ targetMonth: null, plan: null });
  });

  it('validates name and target', async () => {
    const a = await registered(ctx.app);
    const res = await a.post('/savings/goals', { name: '  ', target_amount: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.name.code).toBe('FIELD_REQUIRED');
    expect(res.body.error.fields.target_amount.code).toBe('FIELD_AMOUNT_RANGE');
  });

  it('saved and progress follow deposits: none, partial, exact, over target', async () => {
    const a = await registered(ctx.app);
    const goal = (await a.post('/savings/goals', { name: 'Car', target_amount: 10_000 })).body.goal;

    const d1 = await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 4_000, occurred_on: '2026-11-01' });
    expect(d1.status).toBe(201);
    expect(d1.body.goal).toMatchObject({ saved: 4_000, progress: 0.4 });

    const d2 = await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 6_000 });
    expect(d2.body.deposit.occurredOn).toBe('2026-12-09'); // defaults to today in Bangkok
    expect(d2.body.goal).toMatchObject({ saved: 10_000, progress: 1 });

    await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 5_000 });
    expect((await a.get('/savings/goals')).body.goals[0]).toMatchObject({ saved: 15_000, progress: 1.5 });

    const hist = await a.get(`/savings/goals/${goal.id}/deposits`);
    expect(hist.body.deposits.map((d: any) => d.amount)).toEqual([5_000, 6_000, 4_000]);
  });

  it('edit and delete deposits update the saved amount', async () => {
    const a = await registered(ctx.app);
    const goal = (await a.post('/savings/goals', { name: 'Fund', target_amount: 20_000 })).body.goal;
    const dep = (await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 5_000 })).body.deposit;

    const patched = await a.patch(`/savings/deposits/${dep.id}`, { amount: 8_000 });
    expect(patched.status).toBe(200);
    expect(patched.body.goal.saved).toBe(8_000);

    expect((await a.del(`/savings/deposits/${dep.id}`)).status).toBe(200);
    expect((await a.get('/savings/goals')).body.goals[0].saved).toBe(0);
    expect((await a.del(`/savings/deposits/${dep.id}`)).status).toBe(404);
  });

  it('rename, retarget and delete a goal; deleted goal takes deposits with it', async () => {
    const a = await registered(ctx.app);
    const goal = (await a.post('/savings/goals', { name: 'Old', target_amount: 1_000 })).body.goal;
    const dep = (await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 500 })).body.deposit;

    const p = await a.patch(`/savings/goals/${goal.id}`, { name: 'New', target_amount: 2_000 });
    expect(p.body.goal).toMatchObject({ name: 'New', targetAmount: 2_000, saved: 500, progress: 0.25 });

    expect((await a.del(`/savings/goals/${goal.id}`)).status).toBe(200);
    expect((await a.get('/savings/goals')).body.goals).toEqual([]);
    expect((await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 100 })).status).toBe(404);
    expect((await a.patch(`/savings/deposits/${dep.id}`, { amount: 1 })).status).toBe(404);
  });

  it('totals add up across goals', async () => {
    const a = await registered(ctx.app);
    const g1 = (await a.post('/savings/goals', { name: 'A', target_amount: 3_000 })).body.goal;
    const g2 = (await a.post('/savings/goals', { name: 'B', target_amount: 1_000 })).body.goal;
    await a.post(`/savings/goals/${g1.id}/deposits`, { amount: 1_000 });
    await a.post(`/savings/goals/${g2.id}/deposits`, { amount: 1_000 });
    expect((await a.get('/savings/goals')).body.totals).toEqual({ target: 4_000, saved: 2_000, progress: 0.5, perMonth: 0 });
  });

  it('savings never change the income − expense balance or the monthly chart', async () => {
    const a = await registered(ctx.app);
    await a.post('/entries', { type: 'income', name: 'Salary', amount: 10_000, occurred_on: '2026-12-01' });
    await a.post('/entries', { type: 'expense', name: 'Rent', amount: 4_000, occurred_on: '2026-12-02' });
    const before = (await a.get('/reports/summary?month=2026-12')).body;
    const chartBefore = (await a.get('/reports/monthly?months=6')).body;

    const goal = (await a.post('/savings/goals', { name: 'Trip', target_amount: 50_000 })).body.goal;
    const dep = (await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 3_000, occurred_on: '2026-12-05' })).body.deposit;
    await a.patch(`/savings/deposits/${dep.id}`, { amount: 3_500 });
    expect((await a.get('/reports/summary?month=2026-12')).body).toEqual(before);
    expect((await a.get('/reports/monthly?months=6')).body).toEqual(chartBefore);
    await a.del(`/savings/goals/${goal.id}`);
    expect((await a.get('/reports/summary?month=2026-12')).body).toEqual(before);
  });

  it("user A cannot see or touch user B's goals and deposits", async () => {
    const a = await registered(ctx.app, 'a@example.com');
    const b = await registered(ctx.app, 'b@example.com');
    const goal = (await b.post('/savings/goals', { name: 'B secret', target_amount: 1_000 })).body.goal;
    const dep = (await b.post(`/savings/goals/${goal.id}/deposits`, { amount: 100 })).body.deposit;

    expect((await a.get('/savings/goals')).body.goals).toEqual([]);
    expect((await a.get(`/savings/goals/${goal.id}/deposits`)).status).toBe(404);
    expect((await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 100 })).status).toBe(404);
    expect((await a.patch(`/savings/goals/${goal.id}`, { name: 'x' })).status).toBe(404);
    expect((await a.del(`/savings/goals/${goal.id}`)).status).toBe(404);
    expect((await a.patch(`/savings/deposits/${dep.id}`, { amount: 1 })).status).toBe(404);
    expect((await a.del(`/savings/deposits/${dep.id}`)).status).toBe(404);

    expect((await b.get('/savings/goals')).body.goals[0]).toMatchObject({ name: 'B secret', saved: 100 });
  });

  it('bad ids are 404, not 500', async () => {
    const a = await registered(ctx.app);
    expect((await a.del('/savings/goals/not-a-uuid')).status).toBe(404);
    expect((await a.get('/savings/goals/00000000-0000-0000-0000-000000000000/deposits')).status).toBe(404);
  });

  describe('arranging and restoring', () => {
    const goalNames = async (a: Agent) => (await a.get('/savings/goals')).body.goals.map((g: any) => g.name);
    const goal = async (a: Agent, name: string) => (await a.post('/savings/goals', { name, target_amount: 10_000 })).body.goal.id as string;
    const put = async (a: Agent, id: string, amount: number, day: string) =>
      (await a.post(`/savings/goals/${id}/deposits`, { amount, occurred_on: day })).body.deposit.id as string;
    const amounts = async (a: Agent, id: string) => (await a.get(`/savings/goals/${id}/deposits`)).body.deposits.map((d: any) => d.amount);

    it('keeps the order of goals made by hand, new ones last', async () => {
      const a = await registered(ctx.app);
      const [x, y, z] = [await goal(a, 'x'), await goal(a, 'y'), await goal(a, 'z')];
      expect((await a.req('PUT', '/savings/goals/order', { ids: [z, x, y] })).status).toBe(200);
      await goal(a, 'new');
      expect(await goalNames(a)).toEqual(['z', 'x', 'y', 'new']);
      await a.req('PUT', '/savings/goals/order', { ids: [] });
      expect(await goalNames(a)).toEqual(['x', 'y', 'z', 'new']);
    });

    it('arranges deposits within their day only', async () => {
      const a = await registered(ctx.app);
      const g = await goal(a, 'g');
      const [one, two, old] = [await put(a, g, 1, '2026-12-02'), await put(a, g, 2, '2026-12-02'), await put(a, g, 3, '2026-12-01')];
      expect(await amounts(a, g)).toEqual([2, 1, 3]);
      await a.req('PUT', `/savings/goals/${g}/deposits/order`, { ids: [old, one, two] });
      expect(await amounts(a, g)).toEqual([1, 2, 3]);
      const moved = await a.patch(`/savings/deposits/${one}`, { occurred_on: '2026-12-01' });
      expect(moved.body.deposit.position).toBeNull();
    });

    it('restores a goal with its deposits, but not one deleted before it', async () => {
      const a = await registered(ctx.app);
      const g = await goal(a, 'g');
      const gone = await put(a, g, 100, '2026-12-01');
      await put(a, g, 200, '2026-12-02');
      await a.del(`/savings/deposits/${gone}`);
      ctx.clock.advance(1000);
      await a.del(`/savings/goals/${g}`);
      expect((await a.post(`/savings/deposits/${gone}/restore`)).status).toBe(404); // its goal is gone
      const back = await a.post(`/savings/goals/${g}/restore`);
      expect(back.status).toBe(200);
      expect(back.body.goal.saved).toBe(200);
      expect((await a.post(`/savings/goals/${g}/restore`)).status).toBe(404); // not deleted any more
      expect((await a.post(`/savings/deposits/${gone}/restore`)).body.goal.saved).toBe(300);
    });

    it("never touches someone else's goals or deposits", async () => {
      const a = await registered(ctx.app, 'a@example.com');
      const b = await registered(ctx.app, 'b@example.com');
      const [x, y] = [await goal(a, 'x'), await goal(a, 'y')];
      const [d1, d2] = [await put(a, x, 1, '2026-12-02'), await put(a, x, 2, '2026-12-02')];
      await b.req('PUT', '/savings/goals/order', { ids: [y, x] });
      await b.req('PUT', `/savings/goals/${x}/deposits/order`, { ids: [d1, d2] });
      expect(await goalNames(a)).toEqual(['x', 'y']);
      expect(await amounts(a, x)).toEqual([2, 1]);
      await a.del(`/savings/deposits/${d1}`);
      await a.del(`/savings/goals/${y}`);
      expect((await b.post(`/savings/deposits/${d1}/restore`)).status).toBe(404);
      expect((await b.post(`/savings/goals/${y}/restore`)).status).toBe(404);
      expect((await a.req('PUT', '/savings/goals/order', { ids: ['nope'] })).status).toBe(400);
    });
  });

  describe('per-month plan', () => {
    it('remaining ÷ months left, counting the current month, rounded up', () => {
      // Dec 2026 → Jun 2027 = 7 months (Dec … Jun)
      expect(monthlyPlan(0, 70_000, '2027-06', '2026-12')).toEqual({ monthsLeft: 7, perMonth: 10_000, overdue: false });
      expect(monthlyPlan(10_000, 70_000, '2027-06', '2026-12')).toEqual({ monthsLeft: 7, perMonth: 8_572, overdue: false });
      // target is this month → everything that is left, now
      expect(monthlyPlan(4_000, 10_000, '2026-12', '2026-12')).toEqual({ monthsLeft: 1, perMonth: 6_000, overdue: false });
    });

    it('no plan without a target month or once reached; overdue after the month passes', () => {
      expect(monthlyPlan(0, 10_000, null, '2026-12')).toBeNull();
      expect(monthlyPlan(10_000, 10_000, '2027-06', '2026-12')).toBeNull();
      expect(monthlyPlan(12_000, 10_000, '2027-06', '2026-12')).toBeNull();
      expect(monthlyPlan(3_000, 10_000, '2026-11', '2026-12')).toEqual({ monthsLeft: 0, perMonth: 7_000, overdue: true });
    });

    it('through the API: set, follows deposits and the clock, clear', async () => {
      const a = await registered(ctx.app);
      const res = await a.post('/savings/goals', { name: 'Japan', target_amount: 7_000_000, target_month: '2027-06' });
      expect(res.status).toBe(201);
      const goal = res.body.goal;
      expect(goal).toMatchObject({ targetMonth: '2027-06', plan: { monthsLeft: 7, perMonth: 1_000_000, overdue: false } });

      await a.post(`/savings/goals/${goal.id}/deposits`, { amount: 1_400_000 });
      let g = (await a.get('/savings/goals')).body;
      expect(g.goals[0].plan).toEqual({ monthsLeft: 7, perMonth: 800_000, overdue: false });
      expect(g.totals.perMonth).toBe(800_000);

      // Sessions expire across these jumps, so sign in again each time.
      const relogin = () => a.post('/auth/login', { email: 'a@example.com', password: 'password123' });
      ctx.clock.set('2027-03-15T05:00:00Z'); // Mar → Jun = 4 months
      await relogin();
      g = (await a.get('/savings/goals')).body;
      expect(g.goals[0].plan).toEqual({ monthsLeft: 4, perMonth: 1_400_000, overdue: false });

      ctx.clock.set('2027-07-01T05:00:00Z');
      await relogin();
      g = (await a.get('/savings/goals')).body;
      expect(g.goals[0].plan).toEqual({ monthsLeft: 0, perMonth: 5_600_000, overdue: true });
      expect(g.totals.perMonth).toBe(0); // overdue goals are not part of "this month"

      const renamed = await a.patch(`/savings/goals/${goal.id}`, { name: 'Japan trip' });
      expect(renamed.body.goal.targetMonth).toBe('2027-06'); // untouched when not sent
      const cleared = await a.patch(`/savings/goals/${goal.id}`, { target_month: null });
      expect(cleared.body.goal).toMatchObject({ targetMonth: null, plan: null });
    });

    it('totals.perMonth adds up goals with a plan', async () => {
      const a = await registered(ctx.app);
      await a.post('/savings/goals', { name: 'A', target_amount: 30_000, target_month: '2027-02' }); // 3 months → 10,000
      await a.post('/savings/goals', { name: 'B', target_amount: 5_000, target_month: '2026-12' }); // this month → 5,000
      await a.post('/savings/goals', { name: 'C', target_amount: 99_999 }); // no target month
      expect((await a.get('/savings/goals')).body.totals.perMonth).toBe(15_000);
    });

    it('rejects a malformed or Buddhist-era target month', async () => {
      const a = await registered(ctx.app);
      for (const target_month of ['2027-13', '2570-06', 'June']) {
        const res = await a.post('/savings/goals', { name: 'X', target_amount: 1_000, target_month });
        expect(res.status).toBe(400);
        expect(res.body.error.fields.target_month.code).toBe('FIELD_MONTH');
      }
    });
  });
});
