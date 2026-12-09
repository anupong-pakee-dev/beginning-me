import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { Alert, Field, LanguageSwitcher, useErrorText, useSubmit } from '../components/common';
import { useLocale } from '../i18n';
import { api, ApiError } from '../lib/api';

function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="auth-page">
      <header className="auth-top">
        <span className="brand">฿ {t('app.title')}</span>
        <LanguageSwitcher />
      </header>
      <main className="card auth-card">
        <h1>{title}</h1>
        {children}
      </main>
    </div>
  );
}

/** Shows the form-level message only when there is no field-level one to point at. */
function FormError({ err, fields }: { err: unknown; fields: string[] }) {
  const { error } = useErrorText();
  if (!err) return null;
  if (err instanceof ApiError && fields.some((f) => err.fields[f])) return null;
  return <Alert>{error(err)}</Alert>;
}

export function LoginPage() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { setUser } = useAuth();
  const nav = useNavigate();
  const { field } = useErrorText();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { pending, err, onSubmit } = useSubmit(async () => {
    const { user } = await api.login({ email, password, locale });
    setUser(user);
    nav('/');
  });

  return (
    <AuthShell title={t('auth.login.title')}>
      <form onSubmit={onSubmit} noValidate>
        <FormError err={err} fields={['email', 'password']} />
        <Field label={t('auth.email')} name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={field(err, 'email')} />
        <Field label={t('auth.password')} name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={field(err, 'password')} />
        <button className="btn btn-primary btn-block" disabled={pending}>
          {t('auth.login.submit')}
        </button>
      </form>
      <p className="auth-links">
        <Link to="/forgot-password">{t('auth.login.forgot')}</Link>
      </p>
      <p className="auth-links">
        {t('auth.login.noAccount')} <Link to="/register">{t('auth.login.toRegister')}</Link>
      </p>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { setUser } = useAuth();
  const nav = useNavigate();
  const { field } = useErrorText();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { pending, err, onSubmit } = useSubmit(async () => {
    const { user } = await api.register({ email, password, locale });
    setUser(user);
    nav('/');
  });

  return (
    <AuthShell title={t('auth.register.title')}>
      <form onSubmit={onSubmit} noValidate>
        <FormError err={err} fields={['email', 'password']} />
        <Field label={t('auth.email')} name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={field(err, 'email')} />
        <Field label={t('auth.password')} name="password" type="password" autoComplete="new-password" required minLength={8} hint={t('auth.passwordHint')} value={password} onChange={(e) => setPassword(e.target.value)} error={field(err, 'password')} />
        <button className="btn btn-primary btn-block" disabled={pending}>
          {t('auth.register.submit')}
        </button>
      </form>
      <p className="auth-links">
        {t('auth.register.haveAccount')} <Link to="/login">{t('auth.register.toLogin')}</Link>
      </p>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const { field } = useErrorText();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { pending, err, onSubmit } = useSubmit(async () => {
    await api.forgotPassword(email);
    setSent(true);
  });

  return (
    <AuthShell title={t('auth.forgot.title')}>
      {sent ? (
        <Alert kind="success">{t('auth.forgot.sent')}</Alert>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <p className="muted">{t('auth.forgot.intro')}</p>
          <FormError err={err} fields={['email']} />
          <Field label={t('auth.email')} name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={field(err, 'email')} />
          <button className="btn btn-primary btn-block" disabled={pending}>
            {t('auth.forgot.submit')}
          </button>
        </form>
      )}
      <p className="auth-links">
        <Link to="/login">{t('auth.forgot.back')}</Link>
      </p>
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const { field } = useErrorText();
  const { setUser } = useAuth();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const { pending, err, onSubmit } = useSubmit(async () => {
    await api.resetPassword(token, password);
    setUser(null); // every session was signed out
    setDone(true);
  });

  return (
    <AuthShell title={t('auth.reset.title')}>
      {!token ? (
        <Alert>{t('auth.reset.missingToken')}</Alert>
      ) : done ? (
        <Alert kind="success">{t('auth.reset.done')}</Alert>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <FormError err={err} fields={['password']} />
          <Field label={t('auth.reset.newPassword')} name="password" type="password" autoComplete="new-password" required minLength={8} hint={t('auth.passwordHint')} value={password} onChange={(e) => setPassword(e.target.value)} error={field(err, 'password')} />
          <button className="btn btn-primary btn-block" disabled={pending}>
            {t('auth.reset.submit')}
          </button>
        </form>
      )}
      <p className="auth-links">
        <Link to="/login">{t('auth.forgot.back')}</Link>
      </p>
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const { t } = useTranslation();
  const { error } = useErrorText();
  const { user, refresh } = useAuth();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'pending' | 'ok' | unknown>('pending');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // tokens are single-use: never send twice (StrictMode runs effects twice)
    started.current = true;
    api
      .verifyEmail(token)
      .then(() => {
        setState('ok');
        return refresh().catch(() => {});
      })
      .catch((e) => setState(e));
  }, [token, refresh]);

  return (
    <AuthShell title={t('auth.verify.title')}>
      {state === 'pending' && <p aria-live="polite">{t('auth.verify.verifying')}</p>}
      {state === 'ok' && <Alert kind="success">{t('auth.verify.success')}</Alert>}
      {state !== 'pending' && state !== 'ok' && <Alert>{error(state)}</Alert>}
      {state !== 'pending' && (
        <p className="auth-links">
          <Link to={user ? '/' : '/login'}>{t('auth.verify.continue')}</Link>
        </p>
      )}
    </AuthShell>
  );
}
