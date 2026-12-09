import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { applyLocale, useLocale } from '../i18n';
import { useAuth } from '../auth';
import { LOCALES, type Locale } from '../lib/format';

/** Translates an API error by its code (falls back to the server's message). */
export function useErrorText() {
  const { t } = useTranslation();
  return {
    error: (e: unknown) =>
      e instanceof ApiError ? t(`error.${e.code}`, { defaultValue: e.message }) : t('error.INTERNAL'),
    field: (e: unknown, name: string) => {
      if (!(e instanceof ApiError) || !e.fields[name]) return undefined;
      const f = e.fields[name];
      return t(`field.${f.code}`, { defaultValue: f.message, max: 100, min: 8 });
    },
  };
}

/** Compact TH | EN pill; `full` shows the language names with their year era, for Settings. */
export function LanguageSwitcher({ full = false }: { full?: boolean }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { user, setUser } = useAuth();

  async function choose(l: Locale) {
    if (l === locale) return;
    await applyLocale(l);
    if (user) {
      try {
        setUser((await api.updateSettings({ locale: l })).user);
      } catch {
        /* UI already switched; it will be saved next time */
      }
    }
  }

  return (
    <div className={full ? 'segmented' : 'lang-switch'} style={full ? { width: '100%' } : undefined} role="group" aria-label={t('lang.label')}>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === locale}
          className={`${full ? 'seg' : ''} ${l === locale ? 'active' : ''}`}
          onClick={() => void choose(l)}
        >
          {full ? `${t(`lang.${l}`)} · ${t(`lang.era_${l}`)}` : l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label,
  error,
  hint,
  ref,
  ...input
}: { label: string; error?: string; hint?: string; ref?: Ref<HTMLInputElement> } & InputHTMLAttributes<HTMLInputElement>) {
  const id = input.id ?? input.name;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        ref={ref}
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        {...input}
      />
      {hint && !error && (
        <small id={`${id}-hint`} className="hint">
          {hint}
        </small>
      )}
      {error && (
        <small id={`${id}-err`} className="field-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children: ReactNode }) {
  return (
    <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

/** Small helper for forms: tracks pending state and the last error. */
export function useSubmit<T>(fn: () => Promise<T>) {
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  async function onSubmit(e?: FormEvent) {
    e?.preventDefault();
    setPending(true);
    setErr(null);
    try {
      return await fn();
    } catch (x) {
      setErr(x);
    } finally {
      setPending(false);
    }
  }
  return { pending, err, setErr, onSubmit };
}
