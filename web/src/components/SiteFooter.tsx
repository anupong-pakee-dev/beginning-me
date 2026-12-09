import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { SITE } from '../lib/site';

/**
 * Copyright, policy links and version. `auth` drops the copyright, adds the
 * background-image credit and sits on a glass chip over the photo.
 */
export function SiteFooter({ variant = 'app' }: { variant?: 'app' | 'auth' }) {
  const { t } = useTranslation();
  const year = new Date().getFullYear();
  return (
    <footer className={`site-footer site-footer-${variant}`}>
      {/* The sign-in pages carry only the image credit and links, no copyright line. */}
      {variant === 'app' && (
        <p className="site-footer-copy">
          © {year} {SITE.owner} · {t('footer.rights')}
        </p>
      )}
      <nav className="site-footer-links" aria-label={t('footer.label')}>
        <Link to="/privacy">{t('footer.privacy')}</Link>
        {SITE.contactEmail && <a href={`mailto:${SITE.contactEmail}`}>{t('footer.contact')}</a>}
        {variant === 'auth' && (
          <span>
            {t('footer.bgCredit')}{' '}
            <a href="https://www.freepik.com" target="_blank" rel="noopener noreferrer">
              Freepik
            </a>
          </span>
        )}
        <span className="site-footer-version">v{SITE.version}</span>
      </nav>
    </footer>
  );
}
