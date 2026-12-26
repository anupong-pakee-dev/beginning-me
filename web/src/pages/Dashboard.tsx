import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { Alert, useErrorText } from '../components/common';
import { EntryForm, QuickAdd } from '../components/EntryForm';
import { CopyDialog } from '../components/CopyDialog';
import { ExportDialog } from '../components/ExportDialog';
import { Icon } from '../components/Icon';
import { useLocale } from '../i18n';
import { api, noteUrl, type Entry, type MonthSummary } from '../lib/api';
import { notify } from '../lib/notify';
import { addMonths, currentMonth, formatDate, formatMoney, formatMonthTitle, todayIso } from '../lib/format';
import { Loading } from '../components/Loading';
import { askConfirm } from '../lib/confirm';

function SummaryCards({ s, counts }: { s: MonthSummary; counts: { income: number; expense: number } }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const negative = s.balance < 0;
  const kept = s.income > 0 ? Math.round((s.balance / s.income) * 100) : null;
  return (
    <section className="hero" aria-live="polite">
      <div className="card stat">
        <span className="stat-label">
          <span className="dot dot-income" aria-hidden="true" />
          {t('dashboard.income')}
        </span>
        <span className="stat-value">{formatMoney(s.income, locale)}</span>
        <span className="stat-note">{t('dashboard.count', { count: counts.income })}</span>
      </div>
      <div className="card stat">
        <span className="stat-label">
          <span className="dot dot-expense" aria-hidden="true" />
          {t('dashboard.expense')}
        </span>
        <span className="stat-value">{formatMoney(s.expense, locale)}</span>
        <span className="stat-note">{t('dashboard.count', { count: counts.expense })}</span>
      </div>
      {/* Negative is shown with color + icon + word, never color alone. */}
      <div className={`card stat stat-balance ${negative ? 'negative' : ''}`}>
        <span className="stat-label">{t('dashboard.balance')}</span>
        <span className="stat-value">
          {negative && <span aria-hidden="true">▼ </span>}
          {formatMoney(s.balance, locale)}
        </span>
        {negative ? (
          <span className="badge-negative">{t('dashboard.negative')}</span>
        ) : (
          kept !== null && <span className="stat-note">{t('dashboard.kept', { pct: kept })}</span>
        )}
      </div>
    </section>
  );
}

function EntryRows({
  entries,
  focusId,
  onEdit,
  onDelete,
}: {
  entries: Entry[];
  focusId?: string | null;
  onEdit(e: Entry): void;
  onDelete(e: Entry): void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { sso } = useAuth();
  return (
    <ul className="entries">
      {entries.map((e) => (
        <li key={e.id} data-entry={e.id} className={`entry entry-${e.type}${e.id === focusId ? ' entry-focus' : ''}`}>
          <span className="entry-icon" aria-hidden="true">
            {e.type === 'income' ? '+' : '−'}
          </span>
          <div className="entry-main">
            {/* React escapes text, so user-entered names can't inject HTML. */}
            <span className="entry-name">{e.name}</span>
            <span className="entry-date">{formatDate(e.occurredOn, locale)}</span>
          </div>
          <span className={`entry-amount amount-${e.type}`}>
            {e.type === 'income' ? '+' : '−'}
            {formatMoney(e.amount, locale)}
          </span>
          <div className="entry-actions">
            {sso && e.noteId && (
              <a className="btn icon-btn-sm" href={noteUrl(sso.appUrl, e.noteId)} aria-label={t('dashboard.noteLabel', { name: e.name })} title={t('dashboard.noteLabel', { name: e.name })}>
                <Icon name="notes" size={16} />
              </a>
            )}
            <button type="button" className="btn icon-btn-sm" aria-label={t('dashboard.editLabel', { name: e.name })} onClick={() => onEdit(e)}>
              <Icon name="edit" size={16} />
            </button>
            <button type="button" className="btn icon-btn-sm danger" aria-label={t('dashboard.deleteLabel', { name: e.name })} onClick={() => onDelete(e)}>
              <Icon name="trash" size={16} />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

type Filter = 'all' | 'income' | 'expense';

export function Dashboard() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error } = useErrorText();
  // A link from a note in note_me names the entry's month and the entry to pick out.
  const [params] = useSearchParams();
  const [month, setMonth] = useState(() => {
    const m = params.get('month') ?? '';
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : currentMonth();
  });
  const [focusId] = useState(() => params.get('entry'));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [summary, setSummary] = useState<MonthSummary | null>(null);
  const [loadErr, setLoadErr] = useState<unknown>(null);
  const [form, setForm] = useState<{ entry?: Entry } | null>(null);
  const [copying, setCopying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(async () => {
    setLoadErr(null);
    try {
      const [list, sum] = await Promise.all([api.entries(month), api.summary(month)]);
      setEntries(list.entries);
      setSummary(sum);
    } catch (e) {
      setLoadErr(e);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!focusId) return;
    const el = [...document.querySelectorAll<HTMLElement>(`[data-entry="${CSS.escape(focusId)}"]`)].find((x) => x.offsetParent);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focusId, entries]);

  async function remove(e: Entry) {
    const ok = await askConfirm({
      title: t('confirm.deleteEntry'),
      message: t('dashboard.confirmDelete', { name: e.name }),
      confirmLabel: t('dashboard.delete'),
    });
    if (!ok) return;
    try {
      await api.deleteEntry(e.id);
      notify.success(t('notice.entryDeleted', { name: e.name }));
      await load();
    } catch (x) {
      notify.error(error(x), { title: t('notice.deleteFailed') });
    }
  }

  function saved(e: Entry) {
    const savedMonth = e.occurredOn.slice(0, 7);
    if (savedMonth !== month) setMonth(savedMonth);
    else void load();
  }

  // New entries default to today; when browsing another month, to that month's 1st.
  const isThisMonth = month === currentMonth();
  const defaultDate = isThisMonth ? todayIso() : `${month}-01`;
  const income = entries.filter((e) => e.type === 'income');
  const expense = entries.filter((e) => e.type === 'expense');
  const filtered = filter === 'all' ? entries : filter === 'income' ? income : expense;
  const edit = (e: Entry) => setForm({ entry: e });

  return (
    <div className="dashboard">
      <div className="page-head">
        <nav className="month-bar" aria-label={t('dashboard.monthNav')}>
          <button type="button" className="btn btn-ghost icon-btn" aria-label={t('dashboard.prevMonth')} onClick={() => setMonth(addMonths(month, -1))}>
            <Icon name="prev" />
          </button>
          <h1 className="month-title">{formatMonthTitle(month, locale)}</h1>
          <button type="button" className="btn btn-ghost icon-btn" aria-label={t('dashboard.nextMonth')} onClick={() => setMonth(addMonths(month, 1))}>
            <Icon name="next" />
          </button>
          {!isThisMonth && (
            <button type="button" className="btn btn-link today-link" onClick={() => setMonth(currentMonth())}>
              {t('dashboard.thisMonth')}
            </button>
          )}
        </nav>
        <div className="head-actions">
          <button type="button" className="btn btn-ghost copy-btn" onClick={() => setCopying(true)}>
            <Icon name="copy" size={18} />
            {t('copy.open')}
          </button>
          <button type="button" className="btn btn-ghost export-btn" onClick={() => setExporting(true)}>
            <Icon name="download" size={18} />
            {t('export.open')}
          </button>
        </div>
      </div>

      {!!loadErr && (
        <Alert>
          {error(loadErr)}{' '}
          <button type="button" className="btn btn-link" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </Alert>
      )}

      {summary ? (
        <SummaryCards s={summary} counts={{ income: income.length, expense: expense.length }} />
      ) : (
        !loadErr && <Loading />
      )}

      {/* Hidden until the first load ends, so "no entries yet" never shows while waiting. */}
      <div className="dash-body" hidden={!summary && !loadErr}>
        <div className="dash-lists">
          {/* Phones: one list with a filter */}
          <div className="mobile-list">
            <div className="segmented filter-tabs" role="group" aria-label={t('dashboard.filter')}>
              {(['all', 'income', 'expense'] as const).map((f) => (
                <button key={f} type="button" className={`seg ${filter === f ? 'active' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === 'all' ? t('dashboard.all') : t(`dashboard.${f}`)}
                </button>
              ))}
            </div>
            <section className="card list-card">
              {filtered.length === 0 ? (
                <p className="empty" style={{ paddingTop: '1.25rem' }}>
                  {filter === 'income' ? t('dashboard.emptyIncome') : filter === 'expense' ? t('dashboard.emptyExpense') : t('dashboard.emptyAll')}
                </p>
              ) : (
                <EntryRows entries={filtered} focusId={focusId} onEdit={edit} onDelete={remove} />
              )}
            </section>
          </div>

          {/* Wide screens: income and expenses side by side with the quick-add panel */}
          {[
            { title: t('dashboard.incomeList'), empty: t('dashboard.emptyIncome'), list: income },
            { title: t('dashboard.expenseList'), empty: t('dashboard.emptyExpense'), list: expense },
          ].map((g) => (
            <section key={g.title} className="card list-card desktop-lists">
              <h2>{g.title}</h2>
              {g.list.length === 0 ? <p className="empty">{g.empty}</p> : <EntryRows entries={g.list} focusId={focusId} onEdit={edit} onDelete={remove} />}
            </section>
          ))}
        </div>

        <QuickAdd defaultDate={defaultDate} onSaved={saved} />
      </div>

      <button type="button" className="btn btn-primary fab" onClick={() => setForm({})}>
        <Icon name="plus" size={22} />
        {t('entry.addTitle')}
      </button>

      {copying && (
        <CopyDialog
          month={month}
          defaultType={filter}
          onClose={() => setCopying(false)}
          onCopied={() => void load()}
        />
      )}
      {exporting && <ExportDialog month={month} defaultType={filter} onClose={() => setExporting(false)} />}

      {form && (
        <EntryForm
          entry={form.entry}
          defaultDate={defaultDate}
          onClose={() => setForm(null)}
          onSaved={(e) => {
            setForm(null);
            saved(e);
          }}
        />
      )}
    </div>
  );
}
