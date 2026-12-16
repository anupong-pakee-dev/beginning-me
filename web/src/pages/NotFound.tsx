import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthBackdrop } from '../components/AuthBackdrop';
import { Blossom } from '../components/Blossom';
import { LanguageSwitcher } from '../components/common';
import { Icon } from '../components/Icon';
import { PetalRain } from '../components/PetalRain';
import { SiteFooter } from '../components/SiteFooter';

/** Any address the app doesn't know: a sakura "404" with a way home. */
export function NotFound() {
  const { t } = useTranslation();
  const loc = useLocation();
  const navigate = useNavigate();
  const canGoBack = window.history.length > 1;

  useEffect(() => {
    const before = document.title;
    document.title = `${t('notFound.title')} · ${t('app.title')}`;
    return () => {
      document.title = before;
    };
  }, [t]);

  return (
    <div className="auth-page">
      <AuthBackdrop />
      <div className="auth-layout">
        <header className="auth-top">
          <Link to="/" className="brand auth-chip">
            <span className="brand-mark" aria-hidden="true">
              ฿
            </span>
            {t('app.title')}
          </Link>
          <LanguageSwitcher />
        </header>
        <div className="nf-body">
          <main className="auth-card nf-card">
            <p className="nf-code" aria-label="404">
              <span aria-hidden="true">4</span>
              <Blossom size={92} className="nf-blossom" />
              <span aria-hidden="true">4</span>
            </p>
            <h1>{t('notFound.title')}</h1>
            <p className="auth-sub">{t('notFound.body')}</p>
            <p className="nf-path">
              <span className="muted small">{t('notFound.address')}</span>
              <code>{loc.pathname}</code>
            </p>
            <div className="nf-actions">
              <Link to="/" className="btn btn-primary">
                <Icon name="home" size={18} />
                {t('notFound.home')}
              </Link>
              {canGoBack && (
                <button type="button" className="btn btn-ghost" onClick={() => navigate(-1)}>
                  <Icon name="prev" size={18} />
                  {t('notFound.back')}
                </button>
              )}
            </div>
          </main>
        </div>
        <SiteFooter variant="auth" />
      </div>
      <PetalRain seed={404} count={28} />
    </div>
  );
}
