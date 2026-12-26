import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Agent, registered, setup, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeEach(async () => {
  ctx = await setup();
});
afterEach(async () => {
  await ctx.close();
});

describe('ledger & reports', () => {
  it('requires login', async () => {
    const anon = new Agent(ctx.app);
    const res = await anon.get('/entries');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_UNAUTHENTICATED');
  });

  it('several incomes per month, balance = income − expense', async () => {
    const a = await registered(ctx.app);
    await a.post('/entries', { type: 'income', name: 'เงินเดือน', amount: 3_000_000, occurred_on: '2026-12-01' });
    await a.post('/entries', { type: 'income', name: 'โบนัส', amount: 500_000, occurred_on: '2026-12-15' });
    await a.post('/entries', { type: 'expense', name: 'ค่าเช่า', amount: 1_200_050, occurred_on: '2026-12-02' });

    const s = await a.get('/reports/summary?month=2026-12');
    expect(s.body).toEqual({ month: '2026-12', income: 3_500_000, expense: 1_200_050, balance: 2_299_950 });

    const list = await a.get('/entries?month=2026-12&type=income');
    expect(list.body.entries.map((e: any) => e.name)).toEqual(['โบนัส', 'เงินเดือน']);
  });

  it('lists a span of days, both ends included', async () => {
    const a = await registered(ctx.app);
    const b = await registered(ctx.app, 'other@example.com');
    for (const d of ['2026-10-31', '2026-11-01', '2026-11-30', '2026-12-01', '2026-12-31'])
      await a.post('/entries', { type: d.endsWith('01') ? 'income' : 'expense', name: d, amount: 100, occurred_on: d });
    const names = async (q: string) => (await a.get(`/entries?${q}`)).body.entries.map((e: any) => e.name);

    expect(await names('from=2026-11-01&to=2026-12-01')).toEqual(['2026-12-01', '2026-11-30', '2026-11-01']);
    expect(await names('from=2026-12-31&to=2026-12-31')).toEqual(['2026-12-31']);
    expect(await names('from=2026-10-01&to=2026-12-31&type=income')).toEqual(['2026-12-01', '2026-11-01']);
    expect((await b.get('/entries?from=2026-10-01&to=2026-12-31')).body.entries).toEqual([]);

    expect((await a.get('/entries?from=2026-01-01&to=2027-01-01')).status).toBe(200); // 366 days
    for (const bad of ['from=2026-12-02&to=2026-12-01', 'from=2026-01-01&to=2027-01-02', 'from=2026-12-01', 'to=2026-12-01', 'from=2569-12-01&to=2569-12-31', 'from=2026-02-30&to=2026-03-01'])
      expect((await a.get(`/entries?${bad}`)).status, bad).toBe(400);
  });

  it('copies chosen entries into another month', async () => {
    const a = await registered(ctx.app);
    const b = await registered(ctx.app, 'other@example.com');
    const make = async (ag: Agent, type: string, name: string, d: string) =>
      (await ag.post('/entries', { type, name, amount: 700, occurred_on: d })).body.entry.id as string;
    const salary = await make(a, 'income', 'Salary', '2027-01-25');
    const rent = await make(a, 'expense', 'Rent', '2027-01-31');
    const gone = await make(a, 'expense', 'Deleted', '2027-01-05');
    await a.del(`/entries/${gone}`);
    const theirs = await make(b, 'expense', 'Not yours', '2027-01-05');

    const res = await a.post('/entries/copy', { ids: [salary, rent, rent, gone, theirs], month: '2027-02' });
    expect(res.status).toBe(201);
    const list = (await a.get('/entries?month=2027-02')).body.entries;
    // The 31st becomes the last day of February; a repeated id is copied once.
    expect(list.map((e: any) => [e.type, e.name, e.amount, e.occurredOn, e.noteId])).toEqual([
      ['expense', 'Rent', 700, '2027-02-28', null],
      ['income', 'Salary', 700, '2027-02-25', null],
    ]);
    expect((await a.get('/entries?month=2027-01')).body.entries).toHaveLength(2); // originals stay
    expect((await b.get('/entries?month=2027-02')).body.entries).toEqual([]);

    expect((await a.post('/entries/copy', { ids: [theirs], month: '2027-02' })).status).toBe(404);
    for (const bad of [{ ids: [], month: '2027-02' }, { ids: ['x'], month: '2027-02' }, { ids: [rent], month: '2570-02' }, { ids: [rent] }])
      expect((await a.post('/entries/copy', bad)).status).toBe(400);
    expect((await new Agent(ctx.app).post('/entries/copy', { ids: [rent], month: '2027-02' })).status).toBe(401);
  });

  it('negative balance and empty month', async () => {
    const a = await registered(ctx.app);
    await a.post('/entries', { type: 'income', name: 'Salary', amount: 1000, occurred_on: '2026-11-01' });
    await a.post('/entries', { type: 'expense', name: 'Phone', amount: 2500, occurred_on: '2026-11-03' });
    expect((await a.get('/reports/summary?month=2026-11')).body.balance).toBe(-1500);
    expect((await a.get('/reports/summary?month=2026-10')).body).toEqual({
      month: '2026-10',
      income: 0,
      expense: 0,
      balance: 0,
    });
  });

  it('balance updates after edit and delete', async () => {
    const a = await registered(ctx.app);
    const inc = (await a.post('/entries', { type: 'income', name: 'Salary', amount: 10000, occurred_on: '2026-12-01' })).body.entry;
    const exp = (await a.post('/entries', { type: 'expense', name: 'Food', amount: 3000, occurred_on: '2026-12-01' })).body.entry;

    const patched = await a.patch(`/entries/${exp.id}`, { amount: 4000, name: 'Food & drinks' });
    expect(patched.status).toBe(200);
    expect(patched.body.entry).toMatchObject({ amount: 4000, name: 'Food & drinks', occurredOn: '2026-12-01' });
    expect((await a.get('/reports/summary?month=2026-12')).body.balance).toBe(6000);

    expect((await a.del(`/entries/${inc.id}`)).status).toBe(200);
    expect((await a.get('/reports/summary?month=2026-12')).body.balance).toBe(-4000);
    expect((await a.del(`/entries/${inc.id}`)).status).toBe(404);
  });

  it('entries at the edge of a month land in the right month (Bangkok time)', async () => {
    const a = await registered(ctx.app);
    ctx.clock.set('2026-11-30T16:59:00Z'); // 23:59 in Bangkok
    const late = (await a.post('/entries', { type: 'expense', name: 'Late', amount: 100 })).body.entry;
    ctx.clock.set('2026-11-30T17:01:00Z'); // 00:01 next day in Bangkok
    const early = (await a.post('/entries', { type: 'expense', name: 'Early', amount: 200 })).body.entry;

    expect(late.occurredOn).toBe('2026-11-30');
    expect(early.occurredOn).toBe('2026-12-01');
    expect((await a.get('/reports/summary?month=2026-11')).body.expense).toBe(100);
    expect((await a.get('/reports/summary?month=2026-12')).body.expense).toBe(200);
  });

  it('monthly report fills 6 / 12 months, oldest first', async () => {
    const a = await registered(ctx.app);
    await a.post('/entries', { type: 'income', name: 'A', amount: 500, occurred_on: '2026-08-10' });
    await a.post('/entries', { type: 'expense', name: 'B', amount: 200, occurred_on: '2026-12-01' });
    await a.post('/entries', { type: 'expense', name: 'Too old', amount: 999, occurred_on: '2026-06-30' });

    const six = (await a.get('/reports/monthly?months=6')).body.months;
    expect(six.map((m: any) => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(six[1]).toEqual({ month: '2026-08', income: 500, expense: 0, balance: 500 });
    expect(six[5]).toEqual({ month: '2026-12', income: 0, expense: 200, balance: -200 });

    const twelve = (await a.get('/reports/monthly?months=12')).body.months;
    expect(twelve).toHaveLength(12);
    expect(twelve[5]).toMatchObject({ month: '2026-06', expense: 999 });

    expect((await a.get('/reports/monthly?months=7')).status).toBe(400);
  });

  describe('arranging and restoring', () => {
    const names = async (a: Agent, q = 'month=2026-12') => (await a.get(`/entries?${q}`)).body.entries.map((e: { name: string }) => e.name);
    const add = async (a: Agent, name: string, day: string) =>
      (await a.post('/entries', { type: 'expense', name, amount: 100, occurred_on: day })).body.entry.id as string;

    it('keeps the order made by hand, new entries first, and can go back to dates', async () => {
      const a = await registered(ctx.app);
      const [x, y, z] = [await add(a, 'x', '2026-12-01'), await add(a, 'y', '2026-12-02'), await add(a, 'z', '2026-12-03')];
      expect(await names(a)).toEqual(['z', 'y', 'x']);
      expect((await a.req('PUT', '/entries/order', { month: '2026-12', ids: [x, z, y] })).status).toBe(200);
      expect(await names(a)).toEqual(['x', 'z', 'y']);
      expect(await names(a, 'from=2026-12-01&to=2026-12-31')).toEqual(['z', 'y', 'x']); // exports stay by date

      await add(a, 'new', '2026-12-01');
      expect(await names(a)).toEqual(['new', 'x', 'z', 'y']);

      await a.patch(`/entries/${x}`, { amount: 200 });
      expect(await names(a)).toEqual(['new', 'x', 'z', 'y']);
      expect((await a.patch(`/entries/${x}`, { occurred_on: '2027-01-05' })).body.entry.position).toBeNull();

      await a.req('PUT', '/entries/order', { month: '2026-12', ids: [] });
      expect(await names(a)).toEqual(['z', 'y', 'new']);
    });

    it('restores a deleted entry to its place', async () => {
      const a = await registered(ctx.app);
      const [x, y, z] = [await add(a, 'x', '2026-12-01'), await add(a, 'y', '2026-12-02'), await add(a, 'z', '2026-12-03')];
      await a.req('PUT', '/entries/order', { month: '2026-12', ids: [y, x, z] });
      await a.del(`/entries/${x}`);
      expect(await names(a)).toEqual(['y', 'z']);
      expect((await a.post(`/entries/${x}/restore`)).status).toBe(200);
      expect(await names(a)).toEqual(['y', 'x', 'z']);
      expect((await a.get('/reports/summary?month=2026-12')).body.expense).toBe(300);
      expect((await a.post(`/entries/${x}/restore`)).status).toBe(404); // not deleted any more
    });

    it("never touches someone else's entries, and checks the ids", async () => {
      const a = await registered(ctx.app, 'a@example.com');
      const b = await registered(ctx.app, 'b@example.com');
      const [x, y] = [await add(a, 'x', '2026-12-01'), await add(a, 'y', '2026-12-02')];
      await b.req('PUT', '/entries/order', { month: '2026-12', ids: [x, y] });
      expect(await names(a)).toEqual(['y', 'x']);
      await a.del(`/entries/${x}`);
      expect((await b.post(`/entries/${x}/restore`)).status).toBe(404);
      expect(await names(a)).toEqual(['y']);
      expect((await a.req('PUT', '/entries/order', { month: '2026-12', ids: ['nope'] })).status).toBe(400);
    });
  });

  it('validates input with field codes', async () => {
    const a = await registered(ctx.app);
    const cases: [object, string, string][] = [
      [{ type: 'expense', name: 'x', amount: 0 }, 'amount', 'FIELD_AMOUNT_RANGE'],
      [{ type: 'expense', name: 'x', amount: -5 }, 'amount', 'FIELD_AMOUNT_RANGE'],
      [{ type: 'expense', name: 'x', amount: 10.5 }, 'amount', 'FIELD_AMOUNT_RANGE'],
      [{ type: 'expense', name: 'x', amount: 100_000_000_000 }, 'amount', 'FIELD_AMOUNT_RANGE'],
      [{ type: 'expense', name: '   ', amount: 1 }, 'name', 'FIELD_REQUIRED'],
      [{ type: 'expense', amount: 1 }, 'name', 'FIELD_REQUIRED'],
      [{ type: 'expense', name: 'x'.repeat(101), amount: 1 }, 'name', 'FIELD_TOO_LONG'],
      [{ type: 'gift', name: 'x', amount: 1 }, 'type', 'FIELD_TYPE'],
      [{ type: 'expense', name: 'x', amount: 1, occurred_on: '2569-12-02' }, 'occurred_on', 'FIELD_DATE'],
    ];
    for (const [body, field, code] of cases) {
      const res = await a.post('/entries', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.fields[field]?.code, JSON.stringify(body)).toBe(code);
    }
    const thMsg = (await a.post('/entries', { type: 'expense', name: 'x'.repeat(101), amount: 1 })).body;
    expect(thMsg.error.fields.name.message).toBe('ยาวเกิน 100 ตัวอักษร');
  });

  it('user A cannot see or change user B data', async () => {
    const a = await registered(ctx.app, 'a@example.com');
    const b = await registered(ctx.app, 'b@example.com');
    const entry = (await a.post('/entries', { type: 'income', name: 'A salary', amount: 1000, occurred_on: '2026-12-01' })).body.entry;

    expect((await b.get('/entries?month=2026-12')).body.entries).toEqual([]);
    expect((await b.get('/reports/summary?month=2026-12')).body.income).toBe(0);
    expect((await b.patch(`/entries/${entry.id}`, { amount: 1 })).status).toBe(404);
    expect((await b.del(`/entries/${entry.id}`)).status).toBe(404);
    expect((await a.get('/reports/summary?month=2026-12')).body.income).toBe(1000);
  });

  it('rejects writes without the CSRF header', async () => {
    const a = await registered(ctx.app);
    const res = await a.req('POST', '/entries', { type: 'income', name: 'x', amount: 1 }, { csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });
});
