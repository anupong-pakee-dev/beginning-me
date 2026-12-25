import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { api } from '../lib/api';
import { DemoNotice } from './DemoNotice';
import { LanguageSwitcher, useErrorText } from './common';
import { Icon, type IconName } from './Icon';
import { SiteFooter } from './SiteFooter';

const NAV: { to: string; key: string; icon: IconName; end?: boolean }[] = [
  { to: '/', key: 'nav.dashboard', icon: 'home', end: true },
  { to: '/charts', key: 'nav.charts', icon: 'chart' },
  { to: '/savings', key: 'nav.savings', icon: 'savings' },
  { to: '/sakura', key: 'nav.sakura', icon: 'sakura' },
  { to: '/settings', key: 'nav.settings', icon: 'settings' },
];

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
      <Icon name="warn" size={16} />
      <span>{msg ?? t('banner.unverified')}</span>
      {!msg && (
        <button type="button" className="btn btn-link" onClick={resend} disabled={busy}>
          {t('banner.resend')}
        </button>
      )}
    </div>
  );
}

function Brand() {
  const { t } = useTranslation();
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true">฿</span>
      {t('app.title')}
    </span>
  );
}

export function Layout() {
  const { t } = useTranslation();
  const { user, logout, sso, sendsEmail } = useAuth();
  const nav = useNavigate();
  const links = (className: string, iconSize: number) => [
    ...NAV.map((n) => (
      <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? `${className} active` : className)}>
        <Icon name={n.icon} size={iconSize} />
        {t(n.key)}
      </NavLink>
    )),
    // Same account at note_me (single sign-on): switching apps needs no sign-in.
    sso && (
      <a key="notes" href={sso.appUrl} className={`${className} app-switch`.trim()} title={t('nav.notesTitle')}>
        <Icon name="notes" size={iconSize} />
        {t('nav.notes')}
      </a>
    ),
  ];

  return (
    <div className="app">
      {/* Windows / wide screens: side menu */}
      <aside className="sidebar">
        <Brand />
        <nav aria-label={t('nav.main')} className="side-nav">
          {links('', 20)}
        </nav>
        <div className="sidebar-foot">
          <div className="row">
            <LanguageSwitcher />
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                await logout();
                nav('/login');
              }}
            >
              {t('nav.logout')}
            </button>
          </div>
        </div>
      </aside>

      <div className="app-main">
        {/* Phones: compact header; navigation lives in the bottom tab bar */}
        <header className="mobile-top">
          <Brand />
          <LanguageSwitcher />
        </header>
        {!!user?.settings.demo && (
          <div className="container" style={{ paddingBottom: 0 }}>
            <DemoNotice />
          </div>
        )}
        {user && !user.emailVerified && sendsEmail && (
          <div className="container" style={{ paddingBottom: 0 }}>
            <VerifyBanner />
          </div>
        )}
        <main className="container">
          <Outlet />
        </main>
        <SiteFooter />
      </div>

      <nav aria-label={t('nav.main')} className="tabbar">
        {links('', 24)}
      </nav>
    </div>
  );
}
