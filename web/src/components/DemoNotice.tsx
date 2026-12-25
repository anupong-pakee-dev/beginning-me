import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth';
import { Icon } from './Icon';

/** Shown on every page of a public demo server. */
export function DemoNotice() {
  const { t } = useTranslation();
  const { demo, user } = useAuth();
  if (!demo) return null;
  return (
    <div className="banner demo-notice" role="note">
      <span className="pill demo-pill">{t('demo.label')}</span>
      <Icon name="warn" size={16} />
      <span className="demo-text">{t(user?.settings.demo ? 'demo.trialNotice' : 'demo.notice')}</span>
    </div>
  );
}
