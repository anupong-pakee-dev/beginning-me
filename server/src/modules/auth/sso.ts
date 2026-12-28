import { createHash } from 'node:crypto';
import type { SsoConfig } from '../../config.js';
import { randomToken } from '../../shared/security.js';

/** The note_me account as note_me reports it. */
export interface SsoUser {
  id: string;
  email: string;
  locale: string;
  display_name: string;
}

export interface SsoGrant {
  sessionId: string;
  user: SsoUser;
}

/** Server-to-server calls to note_me (the identity provider). Swapped for a fake in tests. */
export interface SsoClient {
  /** Checks the email and password typed on this app's own sign-in page. Throws SsoError with note_me's code when refused. */
  signIn(input: { email: string; password: string; ip: string; userAgent?: string }): Promise<SsoGrant>;
  /** Trades the one-time code from the callback for the account and a note_me session id. */
  exchange(code: string, codeVerifier: string): Promise<SsoGrant>;
  /** 'inactive' when note_me ended the session (sign-out, password change, suspension…). Throws when note_me cannot be reached. */
  check(sessionId: string): Promise<{ active: true; user: SsoUser } | { active: false }>;
  /** Ends the note_me session that belongs to this sign-in. */
  revoke(sessionId: string): Promise<void>;
  /** A one-time code that signs the person in at note_me, for the browser holding the PKCE verifier. */
  handoff(sessionId: string, codeChallenge: string): Promise<string>;
  /** Creates a note in the person's note_me account and returns its id. */
  createNote(sessionId: string, note: NewNote): Promise<string>;
  /** Which of these notes the person can still open (not deleted, not in the trash). */
  liveNotes(sessionId: string, noteIds: string[]): Promise<string[]>;
}

export class SsoError extends Error {
  constructor(
    message: string,
    /** note_me's error code, when it answered. */
    readonly code?: string,
  ) {
    super(message);
  }
}

/** A note made in note_me: plain text, or a to-do list when `items` is given. */
export interface NewNote {
  title: string;
  body: string;
  items?: string[];
}

/** PKCE (RFC 7636, S256). */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomToken(32);
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** Where the browser goes to sign in at note_me. */
export function authorizeUrl(cfg: SsoConfig, state: string, challenge: string): string {
  const url = new URL('/sso/authorize', cfg.issuer);
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', cfg.redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export class HttpSsoClient implements SsoClient {
  constructor(private cfg: SsoConfig) {}

  private async post<T>(path: string, body: Record<string, unknown>, timeoutMs = 5000): Promise<T> {
    const res = await fetch(`${this.cfg.internalUrl}/api/v1${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'note-me' },
      body: JSON.stringify({ client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: { code?: string } };
    if (!res.ok) throw new SsoError(`note_me ${path} → ${res.status} ${data.error?.code ?? ''}`.trim(), data.error?.code);
    return data;
  }

  async signIn(input: { email: string; password: string; ip: string; userAgent?: string }): Promise<SsoGrant> {
    const r = await this.post<{ session_id: string; user: SsoUser }>(
      '/sso/login',
      { email: input.email, password: input.password, ip: input.ip, user_agent: input.userAgent },
      15_000, // note_me may be waking up, and checks the password slowly on purpose
    );
    return { sessionId: r.session_id, user: r.user };
  }

  async exchange(code: string, codeVerifier: string): Promise<SsoGrant> {
    const r = await this.post<{ session_id: string; user: SsoUser }>('/sso/token', {
      code,
      code_verifier: codeVerifier,
      redirect_uri: this.cfg.redirectUri,
    });
    return { sessionId: r.session_id, user: r.user };
  }

  async check(sessionId: string) {
    const r = await this.post<{ active: boolean; user?: SsoUser }>('/sso/session', { session_id: sessionId });
    return r.active && r.user ? { active: true as const, user: r.user } : { active: false as const };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.post('/sso/revoke', { session_id: sessionId });
  }

  async handoff(sessionId: string, codeChallenge: string): Promise<string> {
    return (await this.post<{ code: string }>('/sso/handoff', { session_id: sessionId, code_challenge: codeChallenge })).code;
  }

  async createNote(sessionId: string, note: NewNote): Promise<string> {
    const r = await this.post<{ note_id: string }>('/sso/notes', {
      session_id: sessionId,
      title: note.title,
      body: note.body,
      ...(note.items ? { kind: 'todo', items: note.items } : {}),
    });
    return r.note_id;
  }

  async liveNotes(sessionId: string, noteIds: string[]): Promise<string[]> {
    return (await this.post<{ note_ids: string[] }>('/sso/notes/live', { session_id: sessionId, note_ids: noteIds })).note_ids;
  }
}
