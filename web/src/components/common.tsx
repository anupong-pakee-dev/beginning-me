import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { applyLocale, useLocale } from '../i18n';
import { useAuth } from '../auth';
import { LOCALES, type Locale } from '../lib/format';
import { Calculator } from './Calculator';
import type { NoticeKind } from '../lib/notify';
import { Blossom } from './Blossom';
import { Icon } from './Icon';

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
          {full ? (
            <span>
              <span className="nowrap">{t(`lang.${l}`)} ·</span> <span className="nowrap">{t(`lang.era_${l}`)}</span>
            </span>
          ) : (
            l.toUpperCase()
          )}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label,
  error,
  hint,
  hintOk,
  labelAside,
  revealable,
  onCalc,
  ref,
  ...input
}: {
  label: string;
  error?: string;
  hint?: string;
  /** Show the hint as a check: green with a tick when true, neutral when false. */
  hintOk?: boolean;
  /** Shown at the end of the label row, e.g. a "Forgot password?" link. */
  labelAside?: ReactNode;
  /** Password inputs: adds a show/hide button. */
  revealable?: boolean;
  /** Amount inputs: adds a calculator button; called with the result the user puts in. */
  onCalc?(text: string): void;
  ref?: Ref<HTMLInputElement>;
} & InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const id = input.id ?? input.name;
  const closeCalc = () => {
    setCalcOpen(false);
    if (id) document.getElementById(id)?.focus();
  };
  const field = (
    <input
      ref={ref}
      id={id}
      aria-invalid={!!error}
      aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
      {...input}
      type={revealable && shown ? 'text' : input.type}
    />
  );
  return (
    <div className="field">
      {labelAside ? (
        <div className="field-label-row">
          <label htmlFor={id}>{label}</label>
          {labelAside}
        </div>
      ) : (
        <label htmlFor={id}>{label}</label>
      )}
      {revealable ? (
        <div className="input-reveal">
          {field}
          <button type="button" className="reveal-btn" aria-pressed={shown} aria-label={shown ? t('auth.hidePassword') : t('auth.showPassword')} onClick={() => setShown(!shown)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
              {shown && <path d="M3 3l18 18" />}
            </svg>
          </button>
        </div>
      ) : onCalc ? (
        <div className="input-calc">
          {field}
          <button
            type="button"
            className={`calc-toggle ${calcOpen ? 'active' : ''}`}
            aria-expanded={calcOpen}
            aria-controls={`${id}-calc`}
            aria-label={t('calc.open')}
            title={t('calc.open')}
            onClick={() => setCalcOpen(!calcOpen)}
          >
            <Icon name="calculator" size={22} />
          </button>
        </div>
      ) : (
        field
      )}
      {onCalc && calcOpen && (
        <Calculator
          id={`${id}-calc`}
          initial={String(input.value ?? '')}
          onUse={(text) => {
            onCalc(text);
            closeCalc();
          }}
          onClose={closeCalc}
        />
      )}
      {hint && !error && (
        <small id={`${id}-hint`} className={hintOk === undefined ? 'hint' : hintOk ? 'hint check check-ok' : 'hint check'}>
          {hintOk !== undefined && (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {hintOk ? <path d="M20 6 9 17l-5-5" /> : <circle cx="12" cy="12" r="4" />}
            </svg>
          )}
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

export function Alert({ kind = 'error', children }: { kind?: NoticeKind; children: ReactNode }) {
  return (
    <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Blossom kind={kind} size={22} className="alert-blossom" />
      <div className="alert-text">{children}</div>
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
