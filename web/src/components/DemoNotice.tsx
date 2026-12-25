import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth';
import { api } from '../lib/api';

/** Shown on every page of a trial account, with the way to a real one. */
export function DemoNotice() {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (!user?.settings.demo) return null;
  return (
    <div className="banner demo-notice" role="note">
      <span className="pill demo-pill">{t('demo.label')}</span>
      <span className="demo-text">{t('demo.trialNotice')}</span>
      <button
        type="button"
        className="btn btn-link"
        onClick={async () => {
          await api.logout().catch(() => {});
          // A full load: signing out inside the app would send this page to /login first.
          window.location.assign('/register');
        }}
      >
        {t('demo.toRegister')}
      </button>
    </div>
  );
}
