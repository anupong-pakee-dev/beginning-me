import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { SsoClient, SsoUser } from '../src/modules/auth/sso.js';
import { safeNext } from '../src/modules/auth/routes.js';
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
  notes: { id: string; sessionId: string; title: string; body: string }[] = [];

  async createNote(sessionId: string, note: { title: string; body: string }) {
    if (this.down) throw new Error('ECONNREFUSED');
    if (!this.sessions.get(sessionId)?.active) throw new Error('note_me /sso/notes → 401');
    const id = `note-${++this.n}`;
    this.notes.push({ id, sessionId, ...note });
    return id;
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
    expect((await new Agent(ctx!.app).get('/auth/config')).body).toEqual({ sso: null });
    expect((await ctx!.app.inject({ method: 'GET', url: '/api/v1/auth/sso/start' })).statusCode).toBe(404);
    await registered(ctx!.app, 'a@example.com');
  });

  it('start sends the browser to note_me with client, return address, state and an S256 challenge', async () => {
    ctx = await setup({ sso: new FakeNoteMe() });
    const config = (await new Agent(ctx!.app).get('/auth/config')).body;
    expect(config.sso).toMatchObject({
      provider: 'note_me',
      appUrl: 'https://notes.test/',
      accountUrl: 'https://notes.test/#/settings',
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

  it('password sign-up, sign-in, reset and change are off', async () => {
    const fake = new FakeNoteMe();
    ctx = await setup({ sso: fake });
    const a = new Agent(ctx!.app);
    for (const path of ['/auth/register', '/auth/login', '/auth/forgot-password', '/auth/reset-password', '/auth/verify-email']) {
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
