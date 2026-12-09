import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, useErrorText } from '../components/common';
import { EntryForm } from '../components/EntryForm';
import { useLocale } from '../i18n';
import { api, type Entry, type EntryType, type MonthSummary } from '../lib/api';
import { addMonths, currentMonth, formatDate, formatMoney, formatMonthTitle, todayIso } from '../lib/format';

function SummaryCards({ s }: { s: MonthSummary }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const negative = s.balance < 0;
  return (
    <section className="cards" aria-live="polite">
      <div className="card stat stat-income">
        <span className="stat-label">{t('dashboard.income')}</span>
        <span className="stat-value">{formatMoney(s.income, locale)}</span>
      </div>
      <div className="card stat stat-expense">
        <span className="stat-label">{t('dashboard.expense')}</span>
        <span className="stat-value">{formatMoney(s.expense, locale)}</span>
      </div>
      {/* Negative is shown with color + icon + word, never color alone. */}
      <div className={`card stat stat-balance ${negative ? 'negative' : ''}`}>
        <span className="stat-label">{t('dashboard.balance')}</span>
        <span className="stat-value">
          {negative && <span aria-hidden="true">▼ </span>}
          {formatMoney(s.balance, locale)}
        </span>
        {negative && <span className="badge-negative">{t('dashboard.negative')}</span>}
      </div>
    </section>
  );
}

function EntryList({
  title,
  empty,
  entries,
  onEdit,
  onDelete,
}: {
  title: string;
  empty: string;
  entries: Entry[];
  onEdit(e: Entry): void;
  onDelete(e: Entry): void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  return (
    <section className="card list-card">
      <h2>{title}</h2>
      {entries.length === 0 ? (
        <p className="muted empty">{empty}</p>
      ) : (
        <ul className="entries">
          {entries.map((e) => (
            <li key={e.id} className="entry">
              <div className="entry-main">
                {/* React escapes text, so user-entered names can't inject HTML. */}
                <span className="entry-name">{e.name}</span>
                <span className="entry-date">{formatDate(e.occurredOn, locale)}</span>
              </div>
              <span className={`entry-amount amount-${e.type}`}>{formatMoney(e.amount, locale)}</span>
              <div className="entry-actions">
                <button type="button" className="btn btn-ghost btn-sm" aria-label={t('dashboard.editLabel', { name: e.name })} onClick={() => onEdit(e)}>
                  {t('dashboard.edit')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm danger" aria-label={t('dashboard.deleteLabel', { name: e.name })} onClick={() => onDelete(e)}>
                  {t('dashboard.delete')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Dashboard() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error } = useErrorText();
  const [month, setMonth] = useState(currentMonth());
  const [entries, setEntries] = useState<Entry[]>([]);
  const [summary, setSummary] = useState<MonthSummary | null>(null);
  const [loadErr, setLoadErr] = useState<unknown>(null);
  const [form, setForm] = useState<{ entry?: Entry; type?: EntryType } | null>(null);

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

  async function remove(e: Entry) {
    if (!window.confirm(t('dashboard.confirmDelete', { name: e.name }))) return;
    try {
      await api.deleteEntry(e.id);
      await load();
    } catch (x) {
      setLoadErr(x);
    }
  }

  // New entries default to today; when browsing another month, to that month's 1st.
  const defaultDate = month === currentMonth() ? todayIso() : `${month}-01`;
  const income = entries.filter((e) => e.type === 'income');
  const expense = entries.filter((e) => e.type === 'expense');

  return (
    <div className="dashboard">
      <div className="month-bar">
        <button type="button" className="btn btn-ghost icon-btn" aria-label={t('dashboard.prevMonth')} onClick={() => setMonth(addMonths(month, -1))}>
          ◀
        </button>
        <h1 className="month-title">{formatMonthTitle(month, locale)}</h1>
        <button type="button" className="btn btn-ghost icon-btn" aria-label={t('dashboard.nextMonth')} onClick={() => setMonth(addMonths(month, 1))}>
          ▶
        </button>
      </div>

      {!!loadErr && (
        <Alert>
          {error(loadErr)}{' '}
          <button type="button" className="btn btn-link" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </Alert>
      )}

      {summary ? <SummaryCards s={summary} /> : !loadErr && <p className="muted">{t('common.loading')}</p>}

      <div className="add-row">
        <button type="button" className="btn btn-primary" onClick={() => setForm({})}>
          {t('dashboard.add')}
        </button>
      </div>

      <div className="lists">
        <EntryList title={t('dashboard.incomeList')} empty={t('dashboard.emptyIncome')} entries={income} onEdit={(e) => setForm({ entry: e })} onDelete={remove} />
        <EntryList title={t('dashboard.expenseList')} empty={t('dashboard.emptyExpense')} entries={expense} onEdit={(e) => setForm({ entry: e })} onDelete={remove} />
      </div>

      {form && (
        <EntryForm
          entry={form.entry}
          defaultType={form.type}
          defaultDate={defaultDate}
          onClose={() => setForm(null)}
          onSaved={(saved) => {
            setForm(null);
            const savedMonth = saved.occurredOn.slice(0, 7);
            if (savedMonth !== month) setMonth(savedMonth);
            else void load();
          }}
        />
      )}
    </div>
  );
}
