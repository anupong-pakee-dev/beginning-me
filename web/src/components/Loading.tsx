import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Blossom } from './Blossom';

/**
 * A sakura blossom opening petal by petal. `page` fills the screen, `section`
 * sits where the content will appear. It fades in after a moment, so quick
 * loads don't flash.
 */
export function Loading({ size = 'section', label }: { size?: 'page' | 'section'; label?: string }) {
  const { t } = useTranslation();
  return (
    <div className={`loading loading-${size}`} role="status">
      <Blossom size={size === 'page' ? 84 : 60} className="blossom-loading" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  );
}

/** Submit button that shows a small turning blossom while the request runs. */
export function BusyButton({ pending, children, ...rest }: { pending: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} disabled={pending || rest.disabled} aria-busy={pending}>
      {pending && <Blossom size={20} className="blossom-busy" />}
      {children}
    </button>
  );
}
