import type { Locale } from './format';
import type { MonthlyPlan } from './savings';

export interface User {
  id: string;
  email: string;
  locale: Locale;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  settings: Record<string, unknown>;
  createdAt: string;
}

/** How people sign in here: null = this app's own email + password; otherwise through note_me. */
export interface AuthConfig {
  sso: { provider: 'note_me'; appUrl: string; accountUrl: string; registerUrl: string; forgotUrl: string } | null;
  /** Trial accounts with sample data are on offer next to normal sign-up. */
  demo: boolean;
  /** The server can send emails (verification, password reset). */
  email: boolean;
}

/** Full-page address that starts sign-in at note_me and comes back to `next`. */
export const ssoStartUrl = (next = '/') => `/api/v1/auth/sso/start?next=${encodeURIComponent(next)}`;

export type EntryType = 'income' | 'expense';

export interface Entry {
  id: string;
  type: EntryType;
  name: string;
  amount: number;
  occurredOn: string;
  /** The note_me note attached to this entry. */
  noteId: string | null;
  /** Place in its month's list when arranged by hand; null = by date. */
  position: number | null;
}

/** Where a note_me note opens (the note_me app keeps the note in its own hash route). */
export const noteUrl = (appUrl: string, noteId: string) => `${appUrl.replace(/#.*$/, '')}#/note/${encodeURIComponent(noteId)}`;

export interface MonthSummary {
  month: string;
  income: number;
  expense: number;
  balance: number;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  /** 'YYYY-MM' (CE) the user wants to reach the goal by, or null. */
  targetMonth: string | null;
  saved: number;
  /** saved ÷ target; above 1 once the goal is passed. */
  progress: number;
  /** Per-month amount; only with a target month and while the goal is not reached. */
  plan: MonthlyPlan | null;
  /** The monthly to-do list made for this goal in note_me. */
  noteId: string | null;
  /** Place among the goals when arranged by hand; null = by age. */
  position: number | null;
}

export interface SavingsDeposit {
  id: string;
  goalId: string;
  amount: number;
  occurredOn: string;
  /** The note_me note this deposit was made from. */
  noteId: string | null;
  /** Place within its day when arranged by hand; null = by time added. */
  position: number | null;
}

export interface SavingsOverview {
  goals: SavingsGoal[];
  /** perMonth: sum of every on-track goal's monthly amount. */
  totals: { target: number; saved: number; progress: number; perMonth: number };
}

export interface FieldError {
  code: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, FieldError> = {},
  ) {
    super(message);
  }
}

let locale: Locale = 'th';
export const setApiLocale = (l: Locale) => {
  locale = l;
};

const CSRF_COOKIE = 'csrf_token';
const readCookie = (name: string) =>
  document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);

async function csrfToken(): Promise<string> {
  const existing = readCookie(CSRF_COOKIE);
  if (existing) return decodeURIComponent(existing);
  const res = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  return ((await res.json()) as { csrfToken: string }).csrfToken;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'Accept-Language': locale, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = await csrfToken();

  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Network error');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = (data as { error?: { code: string; message: string; fields?: Record<string, FieldError> } }).error;
    throw new ApiError(res.status, e?.code ?? 'INTERNAL', e?.message ?? res.statusText, e?.fields ?? {});
  }
  return data as T;
}

export const api = {
  // auth
  authConfig: () => request<AuthConfig>('GET', '/auth/config'),
  register: (b: { email: string; password: string; locale: Locale }) =>
    request<{ user: User }>('POST', '/auth/register', b),
  login: (b: { email: string; password: string; locale?: Locale }) => request<{ user: User }>('POST', '/auth/login', b),
  /** Demo mode: a new trial account with sample data. */
  startDemo: (b: { locale: Locale }) => request<{ user: User }>('POST', '/auth/demo', b),
  logout: () => request<{ ok: true }>('POST', '/auth/logout'),
  verifyEmail: (token: string) => request<{ ok: true }>('POST', '/auth/verify-email', { token }),
  resendVerification: () => request<{ ok: true }>('POST', '/auth/resend-verification'),
  forgotPassword: (email: string) => request<{ ok: true }>('POST', '/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) =>
    request<{ ok: true }>('POST', '/auth/reset-password', { token, password }),
  // account
  me: () => request<{ user: User; features: string[] }>('GET', '/account/me'),
  updateSettings: (b: { locale?: Locale }) => request<{ user: User }>('PATCH', '/account/settings', b),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('POST', '/account/change-password', { currentPassword, newPassword }),
  // ledger
  entries: (month: string) => request<{ month: string; entries: Entry[] }>('GET', `/entries?month=${month}`),
  /** Both days included; at most 366 days. */
  entriesBetween: (from: string, to: string) => request<{ entries: Entry[] }>('GET', `/entries?from=${from}&to=${to}`),
  /** `note` makes a new note in note_me and attaches it (single sign-on only). */
  createEntry: (b: { type: EntryType; name: string; amount: number; occurred_on: string; note?: { body: string } }) =>
    request<{ entry: Entry }>('POST', '/entries', b),
  updateEntry: (id: string, b: Partial<{ type: EntryType; name: string; amount: number; occurred_on: string; note: { body: string } }>) =>
    request<{ entry: Entry }>('PATCH', `/entries/${id}`, b),
  /** Copies entries into `month`, keeping the day of the month. All or nothing. */
  copyEntries: (ids: string[], month: string) => request<{ entries: Entry[] }>('POST', '/entries/copy', { ids, month }),
  /** Which of these note_me notes can still be opened (at most 200). */
  liveNotes: (ids: string[]) => request<{ note_ids: string[] }>('POST', '/notes/live', { note_ids: ids }),
  deleteEntry: (id: string) => request<{ ok: true }>('DELETE', `/entries/${id}`),
  restoreEntry: (id: string) => request<{ entry: Entry }>('POST', `/entries/${id}/restore`, {}),
  /** The month's entries in their new order; no ids = back to date order. */
  arrangeEntries: (month: string, ids: string[]) => request<{ ok: true }>('PUT', '/entries/order', { month, ids }),
  // reports
  summary: (month: string) => request<MonthSummary>('GET', `/reports/summary?month=${month}`),
  monthly: (months: 6 | 12) => request<{ months: MonthSummary[] }>('GET', `/reports/monthly?months=${months}`),
  // savings
  savingsGoals: () => request<SavingsOverview>('GET', '/savings/goals'),
  createGoal: (b: { name: string; target_amount: number; target_month: string | null }) => request<{ goal: SavingsGoal }>('POST', '/savings/goals', b),
  updateGoal: (id: string, b: Partial<{ name: string; target_amount: number; target_month: string | null }>) =>
    request<{ goal: SavingsGoal }>('PATCH', `/savings/goals/${id}`, b),
  deleteGoal: (id: string) => request<{ ok: true }>('DELETE', `/savings/goals/${id}`),
  /** Brings the goal back with its deposits. */
  restoreGoal: (id: string) => request<{ goal: SavingsGoal }>('POST', `/savings/goals/${id}/restore`, {}),
  /** The goals in their new order; no ids = back to the original order. */
  arrangeGoals: (ids: string[]) => request<{ ok: true }>('PUT', '/savings/goals/order', { ids }),
  /** Makes the goal's monthly plan into a to-do list in note_me. */
  goalTodo: (goalId: string) => request<{ goal: SavingsGoal }>('POST', `/savings/goals/${goalId}/todo`, {}),
  deposits: (goalId: string) =>
    request<{ goal: SavingsGoal; deposits: SavingsDeposit[] }>('GET', `/savings/goals/${goalId}/deposits`),
  createDeposit: (goalId: string, b: { amount: number; occurred_on: string }) =>
    request<{ deposit: SavingsDeposit; goal: SavingsGoal }>('POST', `/savings/goals/${goalId}/deposits`, b),
  updateDeposit: (id: string, b: Partial<{ amount: number; occurred_on: string }>) =>
    request<{ deposit: SavingsDeposit; goal: SavingsGoal }>('PATCH', `/savings/deposits/${id}`, b),
  deleteDeposit: (id: string) => request<{ ok: true }>('DELETE', `/savings/deposits/${id}`),
  restoreDeposit: (id: string) => request<{ deposit: SavingsDeposit; goal: SavingsGoal }>('POST', `/savings/deposits/${id}/restore`, {}),
  arrangeDeposits: (goalId: string, ids: string[]) => request<{ ok: true }>('PUT', `/savings/goals/${goalId}/deposits/order`, { ids }),
};
