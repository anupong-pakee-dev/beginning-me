import type en from '../locales/en.js';

export type ErrorCode = keyof typeof en.errors;
export type FieldCode = keyof typeof en.fields;

/** Field error: a stable code plus interpolation params for the translated message. */
export interface FieldError {
  code: FieldCode;
  params?: Record<string, string | number>;
}

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  AUTH_INVALID_CREDENTIALS: 401,
  AUTH_UNAUTHENTICATED: 401,
  AUTH_EMAIL_TAKEN: 409,
  AUTH_TOKEN_INVALID: 400,
  AUTH_ALREADY_VERIFIED: 409,
  AUTH_WRONG_PASSWORD: 400,
  CSRF_INVALID: 403,
  RATE_LIMITED: 429,
  AUTH_SSO_ONLY: 400,
  SSO_FAILED: 502,
  AUTH_SUSPENDED: 403,
  AUTH_EMAIL_UNVERIFIED: 403,
  NOTES_LINK_UNAVAILABLE: 400,
  NOTES_UNREACHABLE: 502,
  NOTE_ALREADY_LINKED: 409,
  PARTNER_INVALID: 401,
  PARTNER_USER_UNKNOWN: 404,
  GOAL_NO_PLAN: 400,
  NOT_FOUND: 404,
  INTERNAL: 500,
};

/** The only error type that carries a message to the client. Codes are language-independent. */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    readonly fields: Record<string, FieldError> = {},
  ) {
    super(code);
    this.status = STATUS[code];
  }
}

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;
