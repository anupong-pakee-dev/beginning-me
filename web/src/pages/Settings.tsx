import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { Alert, Field, LanguageSwitcher, useErrorText, useSubmit } from '../components/common';
import { Icon } from '../components/Icon';
import { useLocale } from '../i18n';
import { api, ApiError } from '../lib/api';
import { formatDate } from '../lib/format';
import { THEME_PREFS, useThemePref } from '../theme';
import { BusyButton } from '../components/Loading';

function ThemePicker() {
  const { t } = useTranslation();
  const [pref, setPref] = useThemePref();
  return (
    <div className="theme-picks" role="radiogroup" aria-label={t('settings.theme')}>
      {THEME_PREFS.map((p) => (
        <button key={p} type="button" role="radio" aria-checked={pref === p} className="theme-pick" onClick={() => setPref(p)}>
          <span className={`theme-preview tp-${p}`} aria-hidden="true">
            <i className="side" />
            <span className="body">
              <i />
              <i />
            </span>
          </span>
          <strong>{t(`theme.${p}`)}</strong>
          <small>{t(`theme.${p}Hint`)}</small>
        </button>
      ))}
    </div>
  );
}

export function Settings() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error, field } = useErrorText();
  const { user, logout, sso, sendsEmail } = useAuth();
  const nav = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [changed, setChanged] = useState(false);
  const [resendMsg, setResendMsg] = useState<string | null>(null);

  const pw = useSubmit(async () => {
    setChanged(false);
    setMismatch(false);
    if (next !== confirm) {
      setMismatch(true);
      return;
    }
    await api.changePassword(current, next);
    setCurrent('');
    setNext('');
    setConfirm('');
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
      <div className="page-head">
        <div>
          <h1>{t('settings.title')}</h1>
          <p className="page-sub">{t('settings.subtitle')}</p>
        </div>
      </div>

      <div className="settings-grid">
        <div className="settings-col">
          <section className="card">
            <h2>{t('settings.account')}</h2>
            <div className="account-row">
              <span className="avatar" aria-hidden="true">
                {user.email.charAt(0).toUpperCase()}
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{user.email}</div>
                <div className="muted small">{t('settings.memberSince', { date: formatDate(user.createdAt.slice(0, 10), locale) })}</div>
              </div>
            </div>
            {user.settings.demo ? null : user.emailVerified ? (
              <span className="pill pill-ok">✓ {t('settings.verified')}</span>
            ) : !sendsEmail ? null : resendMsg ? (
              <Alert kind="info">{resendMsg}</Alert>
            ) : (
              <div className="banner" role="status">
                <Icon name="warn" size={16} />
                <span style={{ flex: 1, minWidth: 180 }}>{t('settings.notVerifiedLong')}</span>
                <button type="button" className="btn btn-link" onClick={resend}>
                  {t('banner.resend')}
                </button>
              </div>
            )}
          </section>

          <section className="card">
            <h2>{t('settings.appearance')}</h2>
            <span className="setting-label">{t('settings.language')}</span>
            <LanguageSwitcher full />
            <span className="setting-label">{t('settings.theme')}</span>
            <ThemePicker />
          </section>
        </div>

        <div className="settings-col">
          {sso ? (
            <section className="card">
              <h2>{t('settings.ssoTitle')}</h2>
              <p className="muted" style={{ marginTop: 0 }}>
                {t('settings.ssoBody')}
              </p>
              <a className="btn" href={sso.accountUrl} target="_blank" rel="noopener">
                {t('settings.ssoOpen')}
              </a>
            </section>
          ) : user.settings.demo ? null : (
            <section className="card">
              <h2>{t('settings.changePassword')}</h2>
              <form onSubmit={pw.onSubmit} noValidate>
                {changed && <Alert kind="success">{t('settings.passwordChanged')}</Alert>}
                {!!pw.err && !pwFieldErr && <Alert>{error(pw.err)}</Alert>}
                <Field label={t('settings.currentPassword')} name="currentPassword" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={field(pw.err, 'currentPassword')} />
                <div className="pw-pair">
                  <Field label={t('settings.newPassword')} name="newPassword" type="password" autoComplete="new-password" minLength={8} hint={t('auth.passwordHint')} value={next} onChange={(e) => setNext(e.target.value)} error={field(pw.err, 'newPassword')} />
                  <Field label={t('settings.confirmPassword')} name="confirmPassword" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={mismatch ? t('settings.mismatch') : undefined} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <BusyButton className="btn btn-primary" pending={pw.pending}>
                    {t('settings.savePassword')}
                  </BusyButton>
                </div>
              </form>
            </section>
          )}

          <section className="card">
            <h2>{t('nav.logout')}</h2>
            <p className="muted" style={{ marginTop: 0 }}>
              {t('settings.logoutHint')}
            </p>
            <button
              type="button"
              className="btn btn-danger-outline"
              onClick={async () => {
                await logout();
                nav('/login');
              }}
            >
              <Icon name="logout" size={18} />
              {t('nav.logout')}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
