import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { SsoError, type SsoClient, type SsoUser } from '../src/modules/auth/sso.js';
import { safeNext } from '../src/modules/auth/routes.js';
import { todoItemText } from '../src/modules/savings/routes.js';
import { Agent, registered, setup, type TestCtx } from './helpers.js';

let ctx: TestCtx | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

/** Stands in for note_me: hands out codes and keeps its own session list. */
class FakeNoteMe implements SsoClient {
  codes = new Map<string, { challenge: string; user: SsoUser }>();
  sessions = new Map<string, { active: boolean; user: SsoUser }>();
  revoked: string[] = [];
  checks = 0;
  down = false;
  private n = 0;

  /** What note_me's /sso/authorize does once the person is signed in there. */
  issueCode(authorizeLocation: string, user: SsoUser): { code: string; state: string } {
    const url = new URL(authorizeLocation);
    const code = `code-${++this.n}-0123456789abcdef`;
    this.codes.set(code, { challenge: url.searchParams.get('code_challenge')!, user });
    return { code, state: url.searchParams.get('state')! };
  }

  passwords = new Map<string, { password: string; user: SsoUser }>();
  signIns: { email: string; ip: string }[] = [];
  refuse: string | null = null;

  async signIn(input: { email: string; password: string; ip: string }) {
    if (this.down) throw new Error('ECONNREFUSED');
    if (this.refuse) throw new SsoError('refused', this.refuse);
    this.signIns.push({ email: input.email, ip: input.ip });
    const a = this.passwords.get(input.email);
    if (a?.password !== input.password) throw new SsoError('refused', 'AUTH_INVALID_CREDENTIALS');
    const sessionId = `nm-session-${++this.n}`;
    this.sessions.set(sessionId, { active: true, user: a.user });
    return { sessionId, user: a.user };
  }

  handoffs: { sessionId: string; challenge: string }[] = [];

  async handoff(sessionId: string, challenge: string) {
    if (this.down || !this.sessions.get(sessionId)?.active) throw new Error('refused');
    this.handoffs.push({ sessionId, challenge });
    return 'handoff-code';
  }

  async exchange(code: string, verifier: string) {
    const c = this.codes.get(code);
    this.codes.delete(code);
    if (!c || createHash('sha256').update(verifier).digest('base64url') !== c.challenge) throw new Error('SSO_CODE_INVALID');
    const sessionId = `nm-session-${++this.n}`;
    this.sessions.set(sessionId, { active: true, user: c.user });
    return { sessionId, user: c.user };
  }

  async check(sessionId: string) {
    this.checks++;
    if (this.down) throw new Error('ECONNREFUSED');
    const s = this.sessions.get(sessionId);
    return s?.active ? { active: true as const, user: s.user } : { active: false as const };
  }

  async revoke(sessionId: string) {
    this.revoked.push(sessionId);
    const s = this.sessions.get(sessionId);
    if (s) s.active = false;
  }
  notes: { id: string; sessionId: string; title: string; body: string; items?: string[] }[] = [];

  async createNote(sessionId: string, note: { title: string; body: string; items?: string[] }) {
    if (this.down) throw new Error('ECONNREFUSED');
    if (!this.sessions.get(sessionId)?.active) throw new Error('note_me /sso/notes → 401');
    const id = `note-${++this.n}`;
    this.notes.push({ id, sessionId, ...note });
    return id;
  }

  deleted = new Set<string>();

  async liveNotes(sessionId: string, noteIds: string[]) {
    if (this.down) throw new Error('ECONNREFUSED');
    if (!this.sessions.get(sessionId)?.active) throw new Error('note_me /sso/notes/live → 401');
    return noteIds.filter((id) => !this.deleted.has(id) && this.notes.some((n) => n.id === id));
  }
}

const NOK: SsoUser = { id: 'nm-user-1', email: 'nok@example.com', locale: 'en', display_name: 'Nok' };

/** Runs the browser side of the flow and returns an Agent holding the budget session. */
async function ssoLogin(fake: FakeNoteMe, user = NOK, next = '/savings') {
  const agent = new Agent(ctx!.app);
  const start = await ctx!.app.inject({ method: 'GET', url: `/api/v1/auth/sso/start?next=${encodeURIComponent(next)}` });
  expect(start.statusCode).toBe(302);
  const ssoCookie = start.cookies.find((c) => c.name === 'budget_sso')!;
  expect(ssoCookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/api/v1/auth/sso' });
  const { code, state } = fake.issueCode(start.headers.location as string, user);
  const cb = await ctx!.app.inject({
    method: 'GET',
    url: `/api/v1/auth/sso/callback?code=${code}&state=${state}`,
    cookies: { budget_sso: ssoCookie.value },
  });
  const sid = cb.cookies.find((c) => c.name === 'budget_sid');
  if (sid) agent.jar.budget_sid = sid.value;
  return { agent, callback: cb, start };
}

describe('sign-in through note_me', () => {
  it('without SSO configured the old sign-in works and the SSO routes do not exist', async () => {
    ctx = await setup();
    expect((await new Agent(ctx!.app).get('/auth/config')).body).toEqual({ sso: null, demo: false, email: true });
    expect((await ctx!.app.inject({ method: 'GET', url: '/api/v1/auth/sso/start' })).statusCode).toBe(404);
    await registered(ctx!.app, 'a@example.com');
  });

  it('start sends the browser to note_me with client, return address, state and an S256 challenge', async () => {
    ctx = await setup({ sso: new FakeNoteMe() });
    const config = (await new Agent(ctx!.app).get('/auth/config')).body;
    expect(config.sso).toMatchObject({
      provider: 'note_me',
      appUrl: 'https://notes.test/sso/enter',
      accountUrl: 'https://notes.test/sso/enter#/settings',
    });

    const res = await ctx!.app.inject({ method: 'GET', url: '/api/v1/auth/sso/start' });
    const url = new URL(res.headers.location as string);
    expect(url.origin + url.pathname).toBe('https://notes.test/sso/authorize');
    expect(url.searchParams.get('client_id')).toBe('budget');
    expect(url.searchParams.get('redirect_uri')).toBe('http://app.test/api/v1/auth/sso/callback');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(url.searchParams.get('state')!.length).toBeGreaterThanOrEqual(16);
  });

  it('callback creates the account, signs in, and returns to the page asked for', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent, callback } = await ssoLogin(fake);
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('/savings');
    const me = (await agent.get('/account/me')).body.user;
    expect(me).toMatchObject({ email: 'nok@example.com', locale: 'en', emailVerified: true });

    // Second sign-in finds the same account by its note_me id
    const again = await ssoLogin(fake);
    expect((await again.agent.get('/account/me')).body.user.id).toBe(me.id);
  });

  it('links an existing account by its email, so its data stays with it', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    // An account made before SSO was switched on
    await ctx!.db.query(`INSERT INTO users (email, password_hash, locale) VALUES ('nok@example.com', 'x', 'th')`);
    const [{ id }] = await ctx!.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'nok@example.com'`);
    await ctx!.db.query(`INSERT INTO entries (user_id, type, name, amount) VALUES ($1, 'income', 'salary', 100)`, [id]);

    const { agent } = await ssoLogin(fake);
    const me = (await agent.get('/account/me')).body.user;
    expect(me.id).toBe(id);
    expect(me.emailVerified).toBe(true);

    // …but never to a second note_me account
    const other = await ssoLogin(fake, { ...NOK, id: 'nm-user-2' });
    expect(other.callback.headers.location).toBe('/login?sso_error=1');
  });

  it('rejects a callback with the wrong state, no state cookie, or a code that does not match the PKCE verifier', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const start = await ctx!.app.inject({ method: 'GET', url: '/api/v1/auth/sso/start' });
    const cookie = start.cookies.find((c) => c.name === 'budget_sso')!.value;
    const { code, state } = fake.issueCode(start.headers.location as string, NOK);
    const cb = (url: string, cookies: Record<string, string> = { budget_sso: cookie }) =>
      ctx!.app.inject({ method: 'GET', url: `/api/v1/auth/sso/callback${url}`, cookies });

    const wrongState = await cb(`?code=${code}&state=x${state}`);
    expect(wrongState.headers.location).toBe('/login?sso_error=1');
    expect(wrongState.cookies.some((c) => c.name === 'budget_sid')).toBe(false);
    expect((await cb(`?code=${code}&state=${state}`, {})).headers.location).toBe('/login?sso_error=1');

    // A code issued for another browser's challenge
    const other = await ctx!.app.inject({ method: 'GET', url: '/api/v1/auth/sso/start' });
    const stolen = fake.issueCode(other.headers.location as string, NOK);
    expect((await cb(`?code=${stolen.code}&state=${state}`)).headers.location).toBe('/login?sso_error=1');
  });

  it('only returns to paths inside this app', () => {
    expect(safeNext('/charts?x=1')).toBe('/charts?x=1');
    for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', '/api/v1/entries', undefined, 42]) {
      expect(safeNext(bad)).toBe('/');
    }
  });

  it("signs in on this app's own page with the shared account, keeping its data", async () => {
    const fake = new FakeNoteMe();
    fake.passwords.set(NOK.email, { password: 'shared password', user: NOK });
    ctx = await setup({ sso: fake });
    await ctx!.db.query(`INSERT INTO users (email, password_hash, locale) VALUES ('nok@example.com', 'x', 'th')`);
    const [{ id }] = await ctx!.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'nok@example.com'`);

    const agent = new Agent(ctx!.app);
    const wrong = await agent.post('/auth/login', { email: NOK.email, password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    expect((await agent.get('/account/me')).status).toBe(401);

    const ok = await agent.post('/auth/login', { email: ' Nok@Example.com ', password: 'shared password', locale: 'th' });
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ id, locale: 'th', emailVerified: true });
    expect(fake.signIns.at(-1)).toEqual({ email: NOK.email, ip: '127.0.0.1' });
    expect((await agent.get('/account/me')).body.user.id).toBe(id);

    // It is a note_me session like any other: signing out ends it there too.
    await agent.post('/auth/logout');
    expect(fake.revoked).toHaveLength(1);
  });

  it('says why note_me refused a sign-in, or that it could not be reached', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const code = async () => (await new Agent(ctx!.app).post('/auth/login', { email: NOK.email, password: 'x' })).body.error.code;
    for (const [theirs, ours] of [
      ['AUTH_RATE_LIMITED', 'RATE_LIMITED'],
      ['ACCOUNT_SUSPENDED', 'AUTH_SUSPENDED'],
      ['EMAIL_NOT_VERIFIED', 'AUTH_EMAIL_UNVERIFIED'],
      ['SSO_CLIENT_INVALID', 'SSO_FAILED'],
    ]) {
      fake.refuse = theirs;
      expect(await code(), theirs).toBe(ours);
    }
    fake.down = true;
    expect(await code()).toBe('SSO_FAILED');
  });

  it('opens note_me signed in, only for someone signed in here through note_me', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const state = 's'.repeat(43);
    const challenge = 'c'.repeat(43);
    const go = async (cookies: Record<string, string>, query = `state=${state}&code_challenge=${challenge}`) => {
      const r = await ctx!.app.inject({ method: 'GET', url: `/api/v1/auth/sso/notes?${query}`, cookies });
      expect(r.statusCode).toBe(302);
      return r.headers.location;
    };
    const failed = 'https://notes.test/sso/enter#error=1';
    expect(await go({})).toBe(failed);

    const { agent } = await ssoLogin(fake);
    expect(await go(agent.jar)).toBe(`https://notes.test/sso/enter#code=handoff-code&state=${state}`);
    expect(fake.handoffs).toEqual([{ sessionId: [...fake.sessions.keys()][0], challenge }]);
    expect(await go(agent.jar, `state=${state}&code_challenge=https://evil.test`)).toBe(failed);
    fake.down = true;
    expect(await go(agent.jar)).toBe(failed);
  });

  it('password sign-up, reset and change are off', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const a = new Agent(ctx!.app);
    for (const path of ['/auth/register', '/auth/forgot-password', '/auth/reset-password', '/auth/verify-email']) {
      const r = await a.post(path, { email: 'x@example.com', password: 'password123', token: 't'.repeat(40) });
      expect(r.body.error.code, path).toBe('AUTH_SSO_ONLY');
    }
    const { agent } = await ssoLogin(fake);
    const r = await agent.post('/account/change-password', { currentPassword: 'x', newPassword: 'password123' });
    expect(r.body.error.code).toBe('AUTH_SSO_ONLY');
  });

  it('a session ended at note_me ends here at the next check; note_me being down does not sign anyone out', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    const [nmSession] = [...fake.sessions.keys()];

    expect((await agent.get('/account/me')).status).toBe(200);
    expect(fake.checks).toBe(0); // just confirmed at sign-in

    ctx!.clock.advance(6 * 60_000);
    fake.down = true;
    expect((await agent.get('/account/me')).status).toBe(200);
    fake.down = false;

    fake.sessions.get(nmSession)!.active = false; // e.g. password changed at note_me
    expect((await agent.get('/account/me')).status).toBe(401);
    fake.sessions.get(nmSession)!.active = true;
    expect((await agent.get('/account/me')).status).toBe(401); // stays signed out here
  });

  it('follows an email change made at note_me', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    const [nmSession] = [...fake.sessions.keys()];
    fake.sessions.get(nmSession)!.user = { ...NOK, email: 'nok.new@example.com' };
    ctx!.clock.advance(6 * 60_000);
    expect((await agent.get('/account/me')).body.user.email).toBe('nok.new@example.com');
  });

  it('signing out here also ends the note_me session for this app', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    await agent.post('/auth/logout');
    expect(fake.revoked).toHaveLength(1);
    expect((await agent.get('/account/me')).status).toBe(401);
  });
});

describe('notes attached to entries (note_me ↔ budget)', () => {
  const SECRET = 's'.repeat(40);
  const partner = (path: string, body: unknown, auth = { id: 'budget', secret: SECRET }) =>
    ctx!.app.inject({
      method: 'POST',
      url: `/api/v1/partner${path}`,
      payload: body as object,
      headers: { authorization: `Bearer ${auth.secret}`, 'x-client-id': auth.id },
    });

  it('adding an entry with a note makes the note in note_me first and keeps its id', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    const res = await agent.post('/entries', { type: 'expense', name: 'Car repair', amount: 250000, occurred_on: '2026-12-15', note: { body: ' Brakes and oil ' } });
    expect(res.status).toBe(201);
    expect(fake.notes).toEqual([{ id: 'note-3', sessionId: 'nm-session-2', title: 'Car repair', body: 'Brakes and oil' }]);
    expect(res.body.entry.noteId).toBe('note-3');
    expect((await agent.get('/entries?month=2026-12')).body.entries[0].noteId).toBe('note-3');

    const plain = await agent.post('/entries', { type: 'income', name: 'Salary', amount: 100, occurred_on: '2026-12-01' });
    expect(plain.body.entry.noteId).toBeNull();
  });

  it('saves nothing when note_me cannot be reached, so the person can try again', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    fake.down = true;
    const res = await agent.post('/entries', { type: 'expense', name: 'Taxi', amount: 100, occurred_on: '2026-12-15', note: { body: '' } });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('NOTES_UNREACHABLE');
    expect((await agent.get('/entries?month=2026-12')).body.entries).toEqual([]);
  });

  it('tells the page which notes were deleted in note_me, and lets a new one take the place of a deleted one', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    const entry = (await agent.post('/entries', { type: 'expense', name: 'Rent', amount: 500000, occurred_on: '2026-12-01', note: { body: 'a' } })).body.entry;
    const goal = (await agent.post('/savings/goals', { name: 'Laptop', target_amount: 300000, target_month: '2027-02' })).body.goal;
    const todo = (await agent.post(`/savings/goals/${goal.id}/todo`, {})).body.goal.noteId;
    const ids = [entry.noteId, todo];
    const live = async () => (await agent.post('/notes/live', { note_ids: ids })).body.note_ids;
    expect(await live()).toEqual(ids);
    expect((await agent.post(`/savings/goals/${goal.id}/todo`, {})).status).toBe(409);

    ids.forEach((id) => fake.deleted.add(id));
    expect(await live()).toEqual([]);
    const again = await agent.patch(`/entries/${entry.id}`, { note: { body: 'b' } });
    expect(again.status).toBe(200);
    expect(again.body.entry.noteId).toBe(fake.notes.at(-1)!.id);
    const todo2 = await agent.post(`/savings/goals/${goal.id}/todo`, {});
    expect(todo2.status).toBe(201);
    expect(todo2.body.goal.noteId).toBe(fake.notes.at(-1)!.id);

    expect((await agent.post('/notes/live', { note_ids: ['not an id'] })).status).toBe(400);
    fake.down = true;
    expect((await agent.post('/notes/live', { note_ids: ids })).status).toBe(502);
  });

  it('a note can be attached once to an entry that has none', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    const id = (await agent.post('/entries', { type: 'expense', name: 'Rent', amount: 500000, occurred_on: '2026-12-01' })).body.entry.id;
    const first = await agent.patch(`/entries/${id}`, { amount: 510000, note: { body: 'December' } });
    expect(first.status).toBe(200);
    expect(first.body.entry).toMatchObject({ amount: 510000, noteId: 'note-3' });
    expect(fake.notes[0]).toMatchObject({ title: 'Rent', body: 'December' });
    const again = await agent.patch(`/entries/${id}`, { note: { body: 'x' } });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('NOTE_ALREADY_LINKED');
  });

  it('password accounts cannot attach notes, and the partner API does not exist without SSO', async () => {
    ctx = await setup();
    const agent = await registered(ctx!.app, 'a@example.com');
    const res = await agent.post('/entries', { type: 'expense', name: 'X', amount: 100, note: { body: '' } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('NOTES_LINK_UNAVAILABLE');
    expect((await partner('/entries/by-notes', { subject: 'x', note_ids: [] })).statusCode).toBe(404);
  });

  it('note_me can add an entry for a note and read back what is attached, with the shared secret only', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    const entry = { subject: NOK.id, note_id: 'n-1', type: 'expense', name: 'Groceries', amount: 4500, occurred_on: '2026-12-14' };

    expect((await partner('/entries', entry, { id: 'budget', secret: 'x'.repeat(40) })).statusCode).toBe(401);
    expect((await partner('/entries', entry, { id: 'other', secret: SECRET })).statusCode).toBe(401);
    expect((await partner('/entries', { ...entry, subject: 'nm-nobody' })).json().error.code).toBe('PARTNER_USER_UNKNOWN');
    expect((await partner('/entries', { ...entry, note_id: '../x' })).statusCode).toBe(400);

    // No cookies and no CSRF header: this is a server-to-server call.
    const created = await partner('/entries', entry);
    expect(created.statusCode).toBe(201);
    const id = created.json().entry.id;
    expect((await agent.get('/entries?month=2026-12')).body.entries).toMatchObject([{ id, name: 'Groceries', amount: 4500, noteId: 'n-1' }]);

    // Changes made in the budget app show up in the note; deleting here does not delete the note.
    await agent.patch(`/entries/${id}`, { amount: 5000 });
    let linked = (await partner('/entries/by-notes', { subject: NOK.id, note_ids: ['n-1', 'n-2'] })).json().entries;
    expect(linked).toMatchObject([{ id, amount: 5000, deleted: false }]);
    await agent.del(`/entries/${id}`);
    linked = (await partner('/entries/by-notes', { subject: NOK.id, note_ids: ['n-1'] })).json().entries;
    expect(linked).toMatchObject([{ id, deleted: true }]);
  });

  it("one person's links are never visible to another", async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    await ssoLogin(fake);
    const other = { ...NOK, id: 'nm-user-2', email: 'other@example.com' };
    await ssoLogin(fake, other);
    await partner('/entries', { subject: NOK.id, note_id: 'shared-id', type: 'income', name: 'Mine', amount: 1 });
    const theirs = (await partner('/entries/by-notes', { subject: other.id, note_ids: ['shared-id'] })).json().entries;
    expect(theirs).toEqual([]);
  });
});

describe('to-do items and savings goals linked with note_me', () => {
  const SECRET = 's'.repeat(40);
  const partner = (path: string, body: unknown) =>
    ctx!.app.inject({
      method: 'POST',
      url: `/api/v1/partner${path}`,
      payload: body as object,
      headers: { authorization: `Bearer ${SECRET}`, 'x-client-id': 'budget' },
    });

  it('an entry or a deposit can come from a ticked to-do item, and the note sees both', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    const goal = (await agent.post('/savings/goals', { name: 'Japan trip', target_amount: 5000000 })).body.goal;

    const entry = await partner('/entries', { subject: NOK.id, note_id: 'shop', note_item_ids: ['milk', 'bread'], type: 'expense', name: 'Milk 45', amount: 4500 });
    expect(entry.json().entry).toMatchObject({ noteId: 'shop', noteItemIds: ['milk', 'bread'] });

    expect((await partner('/savings/goals', { subject: NOK.id })).json().goals).toMatchObject([{ id: goal.id, name: 'Japan trip', saved: 0 }]);
    const dep = await partner('/savings/deposits', { subject: NOK.id, goal_id: goal.id, note_id: 'shop', note_item_ids: ['coins'], amount: 50000, occurred_on: '2026-12-09' });
    expect(dep.statusCode).toBe(201);
    expect(dep.json().goal.saved).toBe(50000);
    expect((await partner('/savings/deposits', { subject: NOK.id, goal_id: '00000000-0000-4000-8000-000000000000', note_id: 'shop', amount: 1 })).statusCode).toBe(404);

    let links = (await partner('/entries/by-notes', { subject: NOK.id, note_ids: ['shop'] })).json();
    expect(links.entries).toMatchObject([{ noteItemIds: ['milk', 'bread'], deleted: false }]);
    expect(links.deposits).toMatchObject([{ goalName: 'Japan trip', amount: 50000, noteItemIds: ['coins'], deleted: false }]);
    expect(links.goals).toEqual([]);

    // Seen from the budget app: the deposit knows its note.
    const history = (await agent.get(`/savings/goals/${goal.id}/deposits`)).body.deposits;
    expect(history).toMatchObject([{ noteId: 'shop', noteItemIds: ['coins'] }]);
    await agent.del(`/savings/deposits/${history[0].id}`);
    links = (await partner('/entries/by-notes', { subject: NOK.id, note_ids: ['shop'] })).json();
    expect(links.deposits).toMatchObject([{ deleted: true }]);
  });

  it("a goal's monthly plan becomes a to-do list in note_me, once", async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const { agent } = await ssoLogin(fake);
    const open = (await agent.post('/savings/goals', { name: 'Someday', target_amount: 100000 })).body.goal;
    const noPlan = await agent.post(`/savings/goals/${open.id}/todo`);
    expect(noPlan.status).toBe(400);
    expect(noPlan.body.error.code).toBe('GOAL_NO_PLAN');

    // December 2026 now; three months to save 25,000.00 (Dec, Jan, Feb).
    const goal = (await agent.post('/savings/goals', { name: 'Laptop', target_amount: 2500000, target_month: '2027-02' })).body.goal;
    const res = await agent.post(`/savings/goals/${goal.id}/todo`);
    expect(res.status).toBe(201);
    const note = fake.notes.at(-1)!;
    expect(note).toMatchObject({
      title: 'Savings: Laptop',
      items: ['Save Dec 2026 · ฿8,333.34', 'Save Jan 2027 · ฿8,333.34', 'Save Feb 2027 · ฿8,333.32'],
    });
    expect(res.body.goal.noteId).toBe(note.id);
    expect((await agent.post(`/savings/goals/${goal.id}/todo`)).status).toBe(409);

    const links = (await partner('/entries/by-notes', { subject: NOK.id, note_ids: [note.id] })).json();
    expect(links.goals).toMatchObject([{ id: goal.id, name: 'Laptop', noteId: note.id }]);
  });

  it('to-do item text shows the month in the person’s calendar and the amount after ฿', () => {
    expect(todoItemText('th', '2026-12', 1000000)).toBe('ออม ธ.ค. 2569 · ฿10,000.00');
    expect(todoItemText('en', '2027-01', 250050)).toBe('Save Jan 2027 · ฿2,500.50');
    expect(todoItemText('ja', '2027-01', 250050)).toBe('貯金 2027年1月 · ฿2,500.50');
  });
});
