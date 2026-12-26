import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../i18n';
import { api, type Entry, type EntryType } from '../lib/api';
import { addMonths, dayInMonth, formatDate, formatMoney, formatMonthTitle } from '../lib/format';
import { notify } from '../lib/notify';
import { Alert, useErrorText } from './common';
import { Icon } from './Icon';
import { BusyButton, Loading } from './Loading';

const sameThing = (e: Entry) => `${e.type}:${e.name.trim().toLowerCase()}`;

/** Picks entries of the month before `month` and adds copies of them to `month`. */
export function CopyDialog({
  month,
  defaultType,
  onClose,
  onCopied,
}: {
  month: string;
  defaultType: 'all' | EntryType;
  onClose(): void;
  onCopied(): void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error } = useErrorText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [type, setType] = useState(defaultType);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  /** What `month` holds already, to point out entries that are there. */
  const [has, setHas] = useState<ReadonlySet<string>>(new Set());
  const [loadErr, setLoadErr] = useState<unknown>(null);
  const [err, setErr] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  const source = addMonths(month, -1);
  const from = formatMonthTitle(source, locale);
  const to = formatMonthTitle(month, locale);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    let stale = false;
    setLoadErr(null);
    Promise.all([api.entries(source), api.entries(month)])
      .then(([r, now]) => {
        if (stale) return;
        const has = new Set(now.entries.map(sameThing));
        setHas(has);
        setEntries([...r.entries].reverse()); // oldest first, like the month was lived
        setPicked(new Set(r.entries.filter((e) => !has.has(sameThing(e))).map((e) => e.id)));
      })
      .catch((e) => !stale && setLoadErr(e));
    return () => {
      stale = true;
    };
  }, [source, month, attempt]);

  const shown = (entries ?? []).filter((e) => type === 'all' || e.type === type);
  // Only what is ticked *and* visible is copied, so the filter never hides something that gets added.
  const chosen = shown.filter((e) => picked.has(e.id));
  const sum = (tp: EntryType) => chosen.reduce((n, e) => (e.type === tp ? n + e.amount : n), 0);

  function toggle(ids: string[], on: boolean) {
    const next = new Set(picked);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    setPicked(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!chosen.length || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.copyEntries(chosen.map((x) => x.id), month);
      notify.success(t('copy.done', { n: r.entries.length, to }));
      onCopied();
      dialog.current?.close();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="modal sheet copy-dialog" onClose={onClose} aria-labelledby="copy-title">
      <div className="sheet-handle" aria-hidden="true" />
      <div className="modal-head">
        <h2 id="copy-title">{t('copy.title', { from })}</h2>
        <button type="button" className="btn icon-btn" aria-label={t('common.close')} onClick={() => dialog.current?.close()}>
          <Icon name="close" />
        </button>
      </div>
      <form onSubmit={submit}>
        <p className="muted small" style={{ marginTop: 0 }}>
          {t('copy.intro', { to })}
        </p>
        <div className="segmented" role="group" aria-label={t('dashboard.filter')}>
          {(['all', 'income', 'expense'] as const).map((f) => (
            <button key={f} type="button" className={`seg ${type === f ? 'active' : ''}`} aria-pressed={type === f} onClick={() => setType(f)}>
              {t(`dashboard.${f}`)}
            </button>
          ))}
        </div>

        {loadErr ? (
          <div style={{ marginTop: '1rem' }}>
            <Alert>
              {error(loadErr)}{' '}
              <button type="button" className="btn btn-link" onClick={() => setAttempt(attempt + 1)}>
                {t('common.retry')}
              </button>
            </Alert>
          </div>
        ) : !entries ? (
          <Loading />
        ) : shown.length === 0 ? (
          <p className="empty">{t(type === 'income' ? 'copy.emptyIncome' : type === 'expense' ? 'copy.emptyExpense' : 'copy.empty', { from })}</p>
        ) : (
          <>
            <div className="copy-head">
              <span className="small" aria-live="polite">
                {t('copy.selected', { n: chosen.length, total: shown.length })}
              </span>
              <button type="button" className="btn btn-link" onClick={() => toggle(shown.map((e) => e.id), chosen.length < shown.length)}>
                {t(chosen.length < shown.length ? 'copy.selectAll' : 'copy.selectNone')}
              </button>
            </div>
            <ul className="copy-list">
              {shown.map((e) => (
                <li key={e.id}>
                  <label>
                    <input type="checkbox" checked={picked.has(e.id)} onChange={(x) => toggle([e.id], x.target.checked)} />
                    <span className="entry-main">
                      <span className="entry-name">{e.name}</span>
                      <span className="entry-date">
                        {formatDate(dayInMonth(e.occurredOn, month), locale)} {has.has(sameThing(e)) && <span className="copy-has">{t('copy.has')}</span>}
                      </span>
                    </span>
                    <span className={`entry-amount amount-${e.type}`}>
                      {e.type === 'income' ? '+' : '−'}
                      {formatMoney(e.amount, locale)}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="small copy-sum">
              {type !== 'expense' && (
                <>
                  {t('dashboard.income')} <strong className="amount-income">{formatMoney(sum('income'), locale)}</strong>
                </>
              )}
              {type === 'all' && ' · '}
              {type !== 'income' && (
                <>
                  {t('dashboard.expense')} <strong className="amount-expense">{formatMoney(sum('expense'), locale)}</strong>
                </>
              )}
              {shown.some((e) => has.has(sameThing(e))) && <span className="muted"> · {t('copy.hasHint')}</span>}
            </p>
          </>
        )}

        {!!err && <Alert>{error(err)}</Alert>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => dialog.current?.close()}>
            {t('common.cancel')}
          </button>
          <BusyButton className="btn btn-primary" pending={busy} disabled={!chosen.length}>
            {busy ? t('copy.working') : t('copy.submit', { n: chosen.length })}
          </BusyButton>
        </div>
      </form>
    </dialog>
  );
}
