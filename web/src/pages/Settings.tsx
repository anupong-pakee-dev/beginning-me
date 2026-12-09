import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { Alert, Field, LanguageSwitcher, useErrorText, useSubmit } from '../components/common';
import { api, ApiError } from '../lib/api';

export function Settings() {
  const { t } = useTranslation();
  const { error, field } = useErrorText();
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [changed, setChanged] = useState(false);
  const [resendMsg, setResendMsg] = useState<string | null>(null);

  const pw = useSubmit(async () => {
    setChanged(false);
    await api.changePassword(current, next);
    setCurrent('');
    setNext('');
    setChanged(true);
  });

  async function resend() {
    try {
      await api.resendVerification();
      setResendMsg(t('banner.resent'));
    } catch (e) {
      setResendMsg(error(e));
    }
  }

  if (!user) return null;
  const pwFieldErr = pw.err instanceof ApiError && Object.keys(pw.err.fields).length > 0;

  return (
    <div className="settings">
      <h1>{t('settings.title')}</h1>

      <section className="card">
        <h2>{t('settings.language')}</h2>
        <LanguageSwitcher />
      </section>

      <section className="card">
        <h2>{t('settings.account')}</h2>
        <p>
          <span className="muted">{t('auth.email')}:</span> {user.email}
        </p>
        <p>
          <span className="muted">{t('settings.emailStatus')}:</span>{' '}
          {user.emailVerified ? (
            <span className="pill pill-ok">✓ {t('settings.verified')}</span>
          ) : (
            <span className="pill pill-warn">! {t('settings.notVerified')}</span>
          )}
        </p>
        {!user.emailVerified &&
          (resendMsg ? (
            <Alert kind="info">{resendMsg}</Alert>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={resend}>
              {t('banner.resend')}
            </button>
          ))}
      </section>

      <section className="card">
        <h2>{t('settings.changePassword')}</h2>
        <form onSubmit={pw.onSubmit} noValidate className="narrow">
          {changed && <Alert kind="success">{t('settings.passwordChanged')}</Alert>}
          {!!pw.err && !pwFieldErr && <Alert>{error(pw.err)}</Alert>}
          <Field label={t('settings.currentPassword')} name="currentPassword" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={field(pw.err, 'currentPassword')} />
          <Field label={t('settings.newPassword')} name="newPassword" type="password" autoComplete="new-password" minLength={8} hint={t('auth.passwordHint')} value={next} onChange={(e) => setNext(e.target.value)} error={field(pw.err, 'newPassword')} />
          <button className="btn btn-primary" disabled={pw.pending}>
            {t('common.save')}
          </button>
        </form>
      </section>

      <section className="card">
        <button
          type="button"
          className="btn btn-ghost danger"
          onClick={async () => {
            await logout();
            nav('/login');
          }}
        >
          {t('nav.logout')}
        </button>
      </section>
    </div>
  );
}
