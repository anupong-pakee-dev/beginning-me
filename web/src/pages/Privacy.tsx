import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { LanguageSwitcher } from '../components/common';
import { BrandMark } from '../components/BrandMark';
import { Icon } from '../components/Icon';
import { SiteFooter } from '../components/SiteFooter';
import { useLocale } from '../i18n';
import { formatDate } from '../lib/format';
import { SITE } from '../lib/site';

interface Section {
  title: string;
  /** `off` is something the app doesn't do yet: shown struck through. */
  items: (string | { off: string })[];
}

/** Public page: readable whether or not the visitor is signed in. */
export function Privacy() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { user } = useAuth();
  const sections = t('privacy.sections', { returnObjects: true }) as Section[];

  return (
    <div className="doc-page">
      <header className="doc-top">
        <Link to={user ? '/' : '/login'} className="brand">
          <BrandMark />
          {t('app.title')}
        </Link>
        <LanguageSwitcher />
      </header>
      <main className="doc-body">
        <Link to={user ? '/settings' : '/login'} className="doc-back">
          <Icon name="prev" size={18} />
          {user ? t('privacy.back') : t('privacy.backLogin')}
        </Link>
        <article className="card doc-card">
          <h1>{t('privacy.title')}</h1>
          <p className="muted">{t('privacy.updated', { date: formatDate(SITE.privacyUpdated, locale) })}</p>
          <p>{t('privacy.intro', { owner: SITE.owner })}</p>
          {sections.map((s) => (
            <section key={s.title}>
              <h2>{s.title}</h2>
              <ul>
                {s.items.map((it) =>
                  typeof it === 'string' ? (
                    <li key={it}>{it}</li>
                  ) : (
                    <li key={it.off} className="muted">
                      <del>{it.off}</del> {t('privacy.notYet')}
                    </li>
                  ),
                )}
              </ul>
            </section>
          ))}
          <section>
            <h2>{t('privacy.contactTitle')}</h2>
            <p>
              {SITE.contactEmail ? (
                <>
                  {t('privacy.contactText')} <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a>
                </>
              ) : (
                t('privacy.contactNone', { owner: SITE.owner })
              )}
            </p>
          </section>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
