import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dismissNotice, dismissNoticeKey, notify, useNotices, type Notice } from '../lib/notify';
import { Blossom } from './Blossom';
import { Icon } from './Icon';

/** The stack of status notices, once for the whole app. */
export function Notices() {
  const notices = useNotices();
  const polite = notices.filter((n) => n.kind !== 'error');
  const urgent = notices.filter((n) => n.kind === 'error');
  return (
    <div className="notices">
      {/* Two live regions so errors are read out at once and the rest when the reader is free. */}
      <div role="alert" aria-live="assertive" className="notice-region">
        {urgent.map((n) => (
          <NoticeCard key={n.id} n={n} />
        ))}
      </div>
      <div role="status" aria-live="polite" className="notice-region">
        {polite.map((n) => (
          <NoticeCard key={n.id} n={n} />
        ))}
      </div>
    </div>
  );
}

function NoticeCard({ n }: { n: Notice }) {
  const { t } = useTranslation();
  const paused = usePausableTimer(n.duration, () => dismissNotice(n.id));
  return (
    <div
      className={`notice notice-${n.kind}`}
      onMouseEnter={() => paused.set('hover', true)}
      onMouseLeave={() => paused.set('hover', false)}
      onFocus={() => paused.set('focus', true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && paused.set('focus', false)}
    >
      <Blossom kind={n.kind} size={34} className="notice-blossom" />
      <div className="notice-text">
        <strong className="notice-title">{n.title ?? t(`notice.kind.${n.kind}`)}</strong>
        <span className="notice-message">{n.message}</span>
      </div>
      {n.action && (
        <button
          type="button"
          className="notice-action"
          onClick={() => {
            n.action!.run();
            dismissNotice(n.id);
          }}
        >
          {n.action.label}
        </button>
      )}
      <button type="button" className="notice-close" aria-label={t('notice.close')} onClick={() => dismissNotice(n.id)}>
        <Icon name="close" size={16} />
      </button>
      {n.duration !== null && (
        // Shows the time left; the clock itself is usePausableTimer (it also runs with reduced motion).
        <span className="notice-timer" style={{ animationDuration: `${n.duration}ms`, animationPlayState: paused.on ? 'paused' : 'running' }} />
      )}
    </div>
  );
}

/** Calls done after ms, but not while the pointer or keyboard focus is on the notice. */
function usePausableTimer(ms: number | null, done: () => void) {
  const [why, setWhy] = useState({ hover: false, focus: false });
  const left = useRef(ms ?? 0);
  const doneRef = useRef(done);
  doneRef.current = done;
  const on = why.hover || why.focus;
  useEffect(() => {
    if (ms === null || on) return;
    const start = Date.now();
    const timer = window.setTimeout(() => doneRef.current(), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current -= Date.now() - start;
    };
  }, [ms, on]);
  return { on, set: (k: 'hover' | 'focus', v: boolean) => setWhy((w) => (w[k] === v ? w : { ...w, [k]: v })) };
}

/** Tells the person when the connection drops and when it is back. */
export function ConnectionNotices() {
  const { t } = useTranslation();
  useEffect(() => {
    const off = () => notify.warning(t('notice.offline'), { title: t('notice.offlineTitle'), duration: null, key: 'connection' });
    const on = () => {
      dismissNoticeKey('connection');
      notify.success(t('notice.online'), { key: 'connection' });
    };
    if (!navigator.onLine) off();
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, [t]);
  return null;
}
