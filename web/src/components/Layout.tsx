import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { api } from '../lib/api';
import { LanguageSwitcher, useErrorText } from './common';

function VerifyBanner() {
  const { t } = useTranslation();
  const { error } = useErrorText();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function resend() {
    setBusy(true);
    try {
      await api.resendVerification();
      setMsg(t('banner.resent'));
    } catch (e) {
      setMsg(error(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="banner" role="status">
      <span aria-hidden="true">⚠️</span>
      <span>{msg ?? t('banner.unverified')}</span>
      {!msg && (
        <button type="button" className="btn btn-link" onClick={resend} disabled={busy}>
          {t('banner.resend')}
        </button>
      )}
    </div>
  );
}

export function Layout() {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const nav = useNavigate();

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">฿ {t('app.title')}</span>
        <nav aria-label={t('nav.main')} className="nav">
          <NavLink to="/" end>
            {t('nav.dashboard')}
          </NavLink>
          <NavLink to="/charts">{t('nav.charts')}</NavLink>
          <NavLink to="/settings">{t('nav.settings')}</NavLink>
        </nav>
        <div className="topbar-right">
          <LanguageSwitcher />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              await logout();
              nav('/login');
            }}
          >
            {t('nav.logout')}
          </button>
        </div>
      </header>
      {user && !user.emailVerified && <VerifyBanner />}
      <main className="container">
        <Outlet />
      </main>
    </div>
  );
}
