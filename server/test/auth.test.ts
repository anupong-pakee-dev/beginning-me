import { afterEach, describe, expect, it } from 'vitest';
import { migrateDown, migrateUp } from '../src/shared/migrate.js';
import { Agent, registered, setup, tokenFrom, type TestCtx } from './helpers.js';

let ctx: TestCtx;
afterEach(async () => {
  await ctx?.close();
});

describe('register / login / logout', () => {
  it('registers, stays signed in, sends a verification email in the chosen language', async () => {
    ctx = await setup();
    const a = new Agent(ctx.app, 'en');
    const res = await a.post('/auth/register', { email: '  Me@Example.COM ', password: 'password123', locale: 'en' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'me@example.com', locale: 'en', emailVerified: false });
    expect(res.body.user.password_hash).toBeUndefined();
    expect(ctx.mail.last()?.subject).toBe('Verify your email');
    expect(ctx.mail.last()?.text).toContain('http://app.test/verify-email?token=');
    expect((await a.get('/account/me')).body.user.email).toBe('me@example.com');
  });

  it('rejects a duplicate email and short passwords', async () => {
    ctx = await setup();
    await registered(ctx.app, 'dup@example.com');
    const a = new Agent(ctx.app);
    expect((await a.post('/auth/register', { email: 'DUP@example.com', password: 'password123' })).body.error.code).toBe(
      'AUTH_EMAIL_TAKEN',
    );
    const short = await a.post('/auth/register', { email: 'x@example.com', password: 'short' });
    expect(short.body.error.fields.password.code).toBe('FIELD_PASSWORD_MIN');
  });

  it('login with wrong password gives a translated error by Accept-Language', async () => {
    ctx = await setup();
    await registered(ctx.app, 'u@example.com');
    const th = await new Agent(ctx.app, 'th-TH').post('/auth/login', { email: 'u@example.com', password: 'nope-nope' });
    const en = await new Agent(ctx.app, 'en-US').post('/auth/login', { email: 'nobody@example.com', password: 'nope-nope' });
    expect(th.status).toBe(401);
    expect(th.body.error).toEqual({ code: 'AUTH_INVALID_CREDENTIALS', message: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', fields: {} });
    expect(en.body.error.message).toBe('Incorrect email or password.');
  });

  it('login saves the locale chosen before signing in; logout ends the session', async () => {
    ctx = await setup();
    await registered(ctx.app, 'u@example.com');
    const a = new Agent(ctx.app, 'en');
    const res = await a.post('/auth/login', { email: 'U@example.com', password: 'password123', locale: 'en' });
    expect(res.status).toBe(200);
    expect(res.body.user.locale).toBe('en');
    expect((await a.get('/account/me')).status).toBe(200);
    await a.post('/auth/logout');
    expect((await a.get('/account/me')).status).toBe(401);
  });

  it('session cookie is HttpOnly + SameSite', async () => {
    ctx = await setup();
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      cookies: { csrf_token: 't' },
      headers: { 'x-csrf-token': 't' },
      payload: { email: 'c@example.com', password: 'password123' },
    });
    const sid = res.cookies.find((c) => c.name === 'budget_sid')!;
    expect(sid.httpOnly).toBe(true);
    expect(sid.sameSite).toBe('Lax');
  });
});

describe('email verification (G)', () => {
  it('verifies once; token cannot be reused', async () => {
    ctx = await setup();
    const a = await registered(ctx.app, 'v@example.com');
    const token = tokenFrom(ctx.mail.last()!.text);
    expect((await a.post('/auth/verify-email', { token })).status).toBe(200);
    expect((await a.get('/account/me')).body.user.emailVerified).toBe(true);
    const again = await a.post('/auth/verify-email', { token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('AUTH_TOKEN_INVALID');
    expect((await a.post('/auth/resend-verification')).body.error.code).toBe('AUTH_ALREADY_VERIFIED');
  });

  it('token expires after 24 hours; resending invalidates the old link', async () => {
    ctx = await setup();
    const a = await registered(ctx.app, 'v@example.com');
    const first = tokenFrom(ctx.mail.last()!.text);
    ctx.clock.advance(25 * 3600_000);
    expect((await a.post('/auth/verify-email', { token: first })).status).toBe(400);

    expect((await a.post('/auth/resend-verification')).status).toBe(200);
    const second = tokenFrom(ctx.mail.last()!.text);
    expect(second).not.toBe(first);
    expect((await a.post('/auth/verify-email', { token: second })).status).toBe(200);
  });
});

describe('forgot / reset / change password', () => {
  async function verifiedUser(email = 'r@example.com') {
    const a = await registered(ctx.app, email);
    await a.post('/auth/verify-email', { token: tokenFrom(ctx.mail.last()!.text) });
    return a;
  }

  it('answers the same for unknown, unverified and verified emails; only verified get a link', async () => {
    ctx = await setup();
    await verifiedUser('r@example.com');
    await registered(ctx.app, 'unverified@example.com');
    const anon = new Agent(ctx.app);
    const before = ctx.mail.sent.length;
    const r1 = await anon.post('/auth/forgot-password', { email: 'nobody@example.com' });
    const r2 = await anon.post('/auth/forgot-password', { email: 'unverified@example.com' });
    const r3 = await anon.post('/auth/forgot-password', { email: 'r@example.com' });
    expect([r1, r2, r3].map((r) => [r.status, r.body])).toEqual([
      [200, { ok: true }],
      [200, { ok: true }],
      [200, { ok: true }],
    ]);
    expect(ctx.mail.sent.length - before).toBe(1);
    expect(ctx.mail.last()!.to).toBe('r@example.com');
  });

  it('reset works once, signs out every session, and the new password works', async () => {
    ctx = await setup();
    const a = await verifiedUser();
    const other = new Agent(ctx.app);
    await other.post('/auth/login', { email: 'r@example.com', password: 'password123' });

    await new Agent(ctx.app).post('/auth/forgot-password', { email: 'r@example.com' });
    const token = tokenFrom(ctx.mail.last()!.text);
    const anon = new Agent(ctx.app);
    expect((await anon.post('/auth/reset-password', { token, password: 'brand-new-pass' })).status).toBe(200);
    expect((await anon.post('/auth/reset-password', { token, password: 'another-pass' })).body.error.code).toBe(
      'AUTH_TOKEN_INVALID',
    );
    expect(ctx.mail.last()!.subject).toBe('รหัสผ่านของคุณถูกเปลี่ยนแล้ว');

    expect((await a.get('/account/me')).status).toBe(401);
    expect((await other.get('/account/me')).status).toBe(401);
    expect((await anon.post('/auth/login', { email: 'r@example.com', password: 'password123' })).status).toBe(401);
    expect((await anon.post('/auth/login', { email: 'r@example.com', password: 'brand-new-pass' })).status).toBe(200);
  });

  it('reset link expires after 30 minutes', async () => {
    ctx = await setup();
    await verifiedUser();
    await new Agent(ctx.app).post('/auth/forgot-password', { email: 'r@example.com' });
    const token = tokenFrom(ctx.mail.last()!.text);
    ctx.clock.advance(31 * 60_000);
    expect((await new Agent(ctx.app).post('/auth/reset-password', { token, password: 'brand-new-pass' })).status).toBe(400);
  });

  it('change password needs the current one and signs out other sessions only', async () => {
    ctx = await setup();
    const a = await verifiedUser();
    const other = new Agent(ctx.app);
    await other.post('/auth/login', { email: 'r@example.com', password: 'password123' });

    const wrong = await a.post('/account/change-password', { currentPassword: 'bad-password', newPassword: 'brand-new-pass' });
    expect(wrong.body.error.code).toBe('AUTH_WRONG_PASSWORD');

    const ok = await a.post('/account/change-password', { currentPassword: 'password123', newPassword: 'brand-new-pass' });
    expect(ok.status).toBe(200);
    expect((await a.get('/account/me')).status).toBe(200);
    expect((await other.get('/account/me')).status).toBe(401);
  });

  it('rate limits forgot-password', async () => {
    ctx = await setup({ rateLimit: true });
    const anon = new Agent(ctx.app);
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await anon.post('/auth/forgot-password', { email: 'x@example.com' })).status);
    expect(codes).toEqual([200, 200, 200, 429]);
  });
});

describe('account settings', () => {
  it('changes locale and rejects unknown values', async () => {
    ctx = await setup();
    const a = await registered(ctx.app);
    expect((await a.patch('/account/settings', { locale: 'ja' })).body.user.locale).toBe('ja');
    expect((await a.patch('/account/settings', { locale: 'en' })).body.user.locale).toBe('en');
    const bad = await a.patch('/account/settings', { locale: 'fr' });
    expect(bad.status).toBe(400);
    // The user's saved locale (en) now drives error messages.
    expect(bad.body.error.fields.locale.message).toBe('Unsupported language.');
  });
});

describe('migrations', () => {
  it('can be rolled back and re-applied', async () => {
    ctx = await setup();
    expect(await migrateDown(ctx.db, 10)).toEqual(['010_locale_ja', '009_savings_position', '008_entry_position', '007_rate_limits', '006_note_items_and_savings', '005_note_links', '004_sso', '003_savings_target_month', '002_savings', '001_init']);
    expect(await migrateUp(ctx.db)).toEqual(['001_init', '002_savings', '003_savings_target_month', '004_sso', '005_note_links', '006_note_items_and_savings', '007_rate_limits', '008_entry_position', '009_savings_position', '010_locale_ja']);
  });
});
