import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { Alert, Field, LanguageSwitcher, useErrorText, useSubmit } from '../components/common';
import { AuthBackdrop } from '../components/AuthBackdrop';
import { Icon } from '../components/Icon';
import { PetalRain } from '../components/PetalRain';
import { SiteFooter } from '../components/SiteFooter';
import { useLocale } from '../i18n';
import { api, ApiError, ssoStartUrl } from '../lib/api';
import { BusyButton, Loading } from '../components/Loading';

function AuthShell({ title, subtitle, children, seed }: { title: string; subtitle?: string; children: ReactNode; seed?: number }) {
  const { t } = useTranslation();
  return (
    <div className="auth-page">
      <AuthBackdrop />
      {/* layer 0: the page and its form */}
      <div className="auth-layout">
        <header className="auth-top">
          <span className="brand auth-chip">
            <span className="brand-mark" aria-hidden="true">
              ฿
            </span>
            {t('app.title')}
          </span>
          <LanguageSwitcher />
        </header>
        <div className="auth-body">
          <div className="auth-tagline auth-chip">
            <p className="auth-tagline-head">{t('auth.tagline')}</p>
            <p className="auth-tagline-sub">{t('auth.taglineSub')}</p>
            <ul className="auth-features" aria-label={t('auth.features')}>
              <li>
                <Icon name="chart" size={16} />
                {t('nav.charts')}
              </li>
              <li>
                <Icon name="savings" size={16} />
                {t('nav.savings')}
              </li>
              <li>
                <Icon name="sakura" size={16} />
                {t('nav.sakura')}
              </li>
            </ul>
          </div>
          <main className="auth-card">
            <span className="auth-emblem" aria-hidden="true">
              <Icon name="sakura" size={22} />
            </span>
            <h1>{title}</h1>
            {subtitle && <p className="auth-sub">{subtitle}</p>}
            {children}
          </main>
        </div>
        <SiteFooter variant="auth" />
      </div>
      {/* layer 1: petals fall in front of everything, including the form */}
      <PetalRain seed={seed} />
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

/** Sign-in through note_me: one button; sign-up and password reset also happen there. */
function SsoLoginPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  return (
    <AuthShell title={t('auth.login.welcome')} subtitle={t('auth.sso.subtitle')}>
      {params.get('sso_error') && <Alert>{t('auth.sso.error')}</Alert>}
      <a className="btn btn-primary btn-block" href={ssoStartUrl('/')}>
        {t('auth.sso.button')}
      </a>
      <p className="auth-links">{t('auth.sso.hint')}</p>
    </AuthShell>
  );
}

/** Straight in to a trial account with sample data, for people who want to look around first. */
function DemoStart() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { setUser } = useAuth();
  const nav = useNavigate();
  const { pending, err, onSubmit } = useSubmit(async () => {
    const { user } = await api.startDemo({ locale });
    setUser(user);
    nav('/');
  });
  return (
    <form onSubmit={onSubmit} className="demo-start">
      <p className="demo-or">{t('demo.or')}</p>
      <FormError err={err} fields={[]} />
      <BusyButton className="btn btn-ghost btn-block" pending={pending}>
        {t(pending ? 'demo.starting' : 'demo.start')}
      </BusyButton>
      <p className="auth-note">{t('demo.startHint')}</p>
    </form>
  );
}

export function LoginPage() {
  const { sso } = useAuth();
  return sso ? <SsoLoginPage /> : <PasswordLoginPage />;
}

function PasswordLoginPage() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { setUser, demo, sendsEmail } = useAuth();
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
    <AuthShell title={t('auth.login.welcome')} subtitle={t('auth.login.subtitle')}>
      <form onSubmit={onSubmit} noValidate>
        <FormError err={err} fields={['email', 'password']} />
        <Field label={t('auth.email')} name="email" type="email" autoComplete="email" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} error={field(err, 'email')} />
        <Field
          label={t('auth.password')}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          revealable
          labelAside={!sendsEmail ? undefined : <Link to="/forgot-password">{t('auth.login.forgot')}</Link>}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={field(err, 'password')}
        />
        <BusyButton className="btn btn-primary btn-block" pending={pending}>
          {t('auth.login.submit')}
        </BusyButton>
      </form>
      <p className="auth-links">
        {t('auth.login.noAccount')} <Link to="/register">{t('auth.login.toRegister')}</Link>
      </p>
      {demo && <DemoStart />}
    </AuthShell>
  );
}

export function RegisterPage() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { setUser, sendsEmail } = useAuth();
  const nav = useNavigate();
  const { field } = useErrorText();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const { pending, err, onSubmit } = useSubmit(async () => {
    if (password !== confirm) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    const { user } = await api.register({ email, password, locale });
    setUser(user);
    nav('/');
  });

  return (
    <AuthShell title={t('auth.register.title')} subtitle={t('auth.register.subtitle')} seed={37}>
      <form onSubmit={onSubmit} noValidate>
        <FormError err={err} fields={['email', 'password']} />
        <Field label={t('auth.email')} name="email" type="email" autoComplete="email" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} error={field(err, 'email')} />
        <Field
          label={t('auth.password')}
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          revealable
          hint={t('auth.passwordHint')}
          hintOk={password.length >= 8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={field(err, 'password')}
        />
        <Field
          label={t('auth.register.confirm')}
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          hint={t(confirm && confirm === password ? 'auth.register.match' : 'auth.register.mustMatch')}
          hintOk={confirm.length > 0 && confirm === password}
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            setMismatch(false);
          }}
          error={mismatch ? t('settings.mismatch') : undefined}
        />
        <BusyButton className="btn btn-primary btn-block" pending={pending}>
          {t('auth.register.submit')}
        </BusyButton>
        <p className="auth-note">{t(sendsEmail ? 'auth.register.verifyNote' : 'auth.register.noRecovery')}</p>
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
          <BusyButton className="btn btn-primary btn-block" pending={pending}>
            {t('auth.forgot.submit')}
          </BusyButton>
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
          <BusyButton className="btn btn-primary btn-block" pending={pending}>
            {t('auth.reset.submit')}
          </BusyButton>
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
      {state === 'pending' && <Loading label={t('auth.verify.verifying')} />}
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
