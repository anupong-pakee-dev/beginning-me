import { z } from 'zod';
import { AppError, type FieldCode, type FieldError } from './errors.js';
import { isValidIsoDate, isValidMonth } from './time.js';
import { LOCALES } from './i18n.js';

export const NAME_MAX = 100;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;
/** ฿999,999,999.99 expressed in satang. */
export const AMOUNT_MAX = 99_999_999_999;

// Each rule carries a field code as its message; parse() turns those into FieldErrors.
const req = { error: 'FIELD_REQUIRED' };

export const emailSchema = z
  .string(req)
  .trim()
  .toLowerCase()
  .min(1, req)
  .max(254, { error: 'FIELD_EMAIL' })
  .pipe(z.email({ error: 'FIELD_EMAIL' }));

export const passwordSchema = z
  .string(req)
  .min(1, req)
  .min(PASSWORD_MIN, { error: 'FIELD_PASSWORD_MIN' })
  .max(PASSWORD_MAX, { error: 'FIELD_TOO_LONG' });

const invalid = { error: 'FIELD_INVALID' };
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ids to copy or arrange in one request. */
export const idsSchema = z.array(z.string(invalid).regex(UUID_RE, invalid), invalid).max(1000, invalid);

export const localeSchema = z.enum(LOCALES, { error: 'FIELD_LOCALE' });
export const entryTypeSchema = z.enum(['income', 'expense'], { error: 'FIELD_TYPE' });
export const entryNameSchema = z
  .string(req)
  .trim()
  .min(1, req)
  .max(NAME_MAX, { error: 'FIELD_TOO_LONG' });
export const amountSchema = z
  .number({ error: 'FIELD_AMOUNT_RANGE' })
  .int({ error: 'FIELD_AMOUNT_RANGE' })
  .min(1, { error: 'FIELD_AMOUNT_RANGE' })
  .max(AMOUNT_MAX, { error: 'FIELD_AMOUNT_RANGE' });
export const isoDateSchema = z.string({ error: 'FIELD_DATE' }).refine(isValidIsoDate, { error: 'FIELD_DATE' });
export const monthSchema = z.string({ error: 'FIELD_MONTH' }).refine(isValidMonth, { error: 'FIELD_MONTH' });
export const tokenSchema = z.string(req).min(1, req).max(200, { error: 'FIELD_INVALID' });

const PARAMS: Partial<Record<FieldCode, Record<string, number>>> = {
  FIELD_TOO_LONG: { max: NAME_MAX },
  FIELD_PASSWORD_MIN: { min: PASSWORD_MIN },
};

/** Validates input; throws AppError(VALIDATION_FAILED) with per-field codes. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  const fields: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : '_';
    if (fields[key]) continue;
    let code = (issue.message.startsWith('FIELD_') ? issue.message : 'FIELD_INVALID') as FieldCode;
    // Missing required keys arrive as type errors with input undefined.
    if (issue.code === 'invalid_type' && (issue as { input?: unknown }).input === undefined && code !== 'FIELD_AMOUNT_RANGE')
      code = 'FIELD_REQUIRED';
    if (issue.code === 'unrecognized_keys') code = 'FIELD_INVALID';
    fields[key] = { code, params: PARAMS[code] };
  }
  throw new AppError('VALIDATION_FAILED', fields);
}
