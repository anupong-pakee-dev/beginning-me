import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, useErrorText } from '../components/common';
import { EntryForm, FrequentChips, QuickAdd, usePhone } from '../components/EntryForm';
import { EntryRows } from '../components/EntryRows';
import { CopyDialog } from '../components/CopyDialog';
import { ExportDialog } from '../components/ExportDialog';
import { Icon, type IconName } from '../components/Icon';
import { MonthTree } from '../components/MonthTree';
import { useAuth } from '../auth';
import { useLocale } from '../i18n';
import { api, type Entry, type MonthSummary } from '../lib/api';
import { notify } from '../lib/notify';
import { addDays, addMonths, currentMonth, formatDay, formatMoney, formatMoneyShort, formatMonthTitle, todayIso } from '../lib/format';
import { useCheckNotes } from '../lib/liveNotes';
import { frequentEntries, groupByDay, perDayLeft, type Frequent } from '../lib/quick';
import { Loading } from '../components/Loading';
import { askConfirm } from '../lib/confirm';
import { mergeOrder } from '../lib/reorder';

type Filter = 'all' | 'income' | 'expense';

/** What is left this month and how long it must last; the two totals filter the list below. */
function Summary({ s, month, filter, onFilter }: { s: MonthSummary; month: string; filter: Filter; onFilter(f: Filter): void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const now = month === currentMonth();
  const negative = s.balance < 0;
  const left = now ? perDayLeft(s.balance, todayIso()) : null;
  const spent = s.income > 0 ? Math.round((s.expense / s.income) * 100) : null;
  return (
    <section className={`card money ${negative ? 'negative' : ''}`} aria-label={t('dashboard.balance')}>
      <div aria-live="polite">
        <span className="money-label">{negative ? t('dashboard.overspent') : now ? t('dashboard.availableNow') : t('dashboard.balance')}</span>
        {/* Negative is shown with color + icon + word, never color alone. */}
        <span className="money-value">
          {negative && <span aria-hidden="true">▼ </span>}
          {formatMoney(Math.abs(s.balance), locale)}
        </span>
        {left && <span className="money-perday">{t('dashboard.perDay', { count: left.days, amount: formatMoneyShort(left.amount, locale) })}</span>}
      </div>
      {spent !== null && (
        <>
          <div className="money-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, spent)}%` }} />
          </div>
          <span className="money-spent">{t('dashboard.spentPct', { pct: spent })}</span>
        </>
      )}
      <div className="money-types" role="group" aria-label={t('dashboard.filter')}>
        {(['income', 'expense'] as const).map((f) => (
          <button key={f} type="button" className={`money-type money-${f}`} aria-pressed={filter === f} onClick={() => onFilter(filter === f ? 'all' : f)}>
            <span className="money-type-label">
              <span className={`dot dot-${f}`} aria-hidden="true" />
              {t(`dashboard.${f}`)}
            </span>
            <span className="money-type-value">{formatMoneyShort(s[f], locale)}</span>
          </button>
        ))}
      </div>
      <p className="money-hint">{t('dashboard.filterHint')}</p>
    </section>
  );
}

/** Phones: copy, export and order behind one button beside the list's title. */
function ListMenu({ items }: { items: { icon: IconName; label: string; run(): void }[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div ref={box} className="list-menu">
      <button ref={button} type="button" className="btn icon-btn" aria-label={t('dashboard.more')} title={t('dashboard.more')} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="more" size={24} />
      </button>
      {open && (
        <div className="list-menu-items">
          {items.map((i) => (
            <button
              key={i.label}
              type="button"
              onClick={() => {
                setOpen(false);
                i.run();
              }}
            >
              <Icon name={i.icon} size={20} />
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** How far back "often used" looks. */
const FREQUENT_DAYS = 120;

export function Dashboard() {
  const { t } = useTranslation();
  const phone = usePhone();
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
  const { sso } = useAuth();
  useCheckNotes(!!sso, entries.map((e) => e.noteId));
  const [summary, setSummary] = useState<MonthSummary | null>(null);
  const [loadErr, setLoadErr] = useState<unknown>(null);
  const [form, setForm] = useState<{ entry?: Entry; preset?: Frequent } | null>(null);
  const [frequent, setFrequent] = useState<Frequent[]>([]);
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
    // Only a shortcut: without it everything still works, so a failure stays quiet.
    const today = todayIso();
    api.entriesBetween(addDays(today, -FREQUENT_DAYS), today).then((r) => setFrequent(frequentEntries(r.entries)), () => {});
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  // The + in the phone menu opens the form, also when pressed on another page.
  const location = useLocation();
  const navigate = useNavigate();
  const wantsAdd = !!(location.state as { add?: boolean } | null)?.add;
  useEffect(() => {
    if (!wantsAdd) return;
    setForm({});
    void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [wantsAdd, navigate, location.pathname, location.search]);

  // For work that ends later (an undo, a save): reload the month on screen by then, not the one it began in.
  const reload = useRef(load);
  reload.current = load;
  // Orders are saved one after the other, so the last one made is the one kept.
  const saving = useRef<Promise<unknown>>(Promise.resolve());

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
    setForm(null);
    await drop(e);
  }

  /** Gone at once, with a way back; dropping on the bin asks nothing first. */
  async function drop(e: Entry) {
    setEntries((list) => list.filter((x) => x.id !== e.id));
    try {
      await api.deleteEntry(e.id);
      notify.success(t('notice.entryDeleted', { name: e.name }), {
        duration: 8000,
        action: { label: t('dashboard.undo'), run: () => void restore(e) },
      });
    } catch (x) {
      notify.error(error(x), { title: t('notice.deleteFailed') });
    }
    await reload.current();
  }

  async function restore(e: Entry) {
    try {
      await api.restoreEntry(e.id);
      notify.success(t('notice.entryRestored', { name: e.name }));
    } catch (x) {
      notify.error(error(x), { title: t('notice.restoreFailed') });
    }
    await reload.current();
  }

  /** `ids` is one list as arranged; none puts the whole month back in date order. */
  function arrange(ids: string[]) {
    const next = ids.length ? mergeOrder(entries, ids).map((e, i) => ({ ...e, position: i + 1 })) : [];
    if (next.length) setEntries(next);
    const save = saving.current.then(() => api.arrangeEntries(month, next.map((e) => e.id)));
    saving.current = save.then(
      () => (next.length ? undefined : reload.current()),
      (x) => {
        notify.error(error(x), { title: t('notice.arrangeFailed') });
        return reload.current();
      },
    );
  }

  function saved(e: Entry, withNote: boolean, isNew: boolean) {
    notify.success(t(isNew ? 'notice.entryAdded' : 'notice.entryUpdated', { name: e.name }), {
      ...(withNote ? { title: t('notice.withNote') } : {}),
      // Undoing would leave the new note behind in note_me, so an entry with one is deleted by hand.
      ...(isNew && !withNote ? { duration: 8000, action: { label: t('dashboard.undo'), run: () => void undoAdd(e) } } : {}),
    });
    // Whatever was saved must be in view.
    if (filter !== 'all' && filter !== e.type) setFilter('all');
    const savedMonth = e.occurredOn.slice(0, 7);
    if (savedMonth !== month) setMonth(savedMonth);
    else void load();
  }

  async function undoAdd(e: Entry) {
    try {
      await api.deleteEntry(e.id);
      notify.success(t('notice.entryDeleted', { name: e.name }));
    } catch (x) {
      notify.error(error(x), { title: t('notice.deleteFailed') });
    }
    await reload.current();
  }

  // New entries default to today; when browsing another month, to that month's 1st.
  const isThisMonth = month === currentMonth();
  const defaultDate = isThisMonth ? todayIso() : `${month}-01`;
  const days = groupByDay(filter === 'all' ? entries : entries.filter((e) => e.type === filter));
  const today = todayIso();
  const dayName = (d: string) => (d === today ? t('entry.today') : d === addDays(today, -1) ? t('entry.yesterday') : formatDay(d, locale));
  const arranged = entries.some((e) => e.position !== null);
  const often = frequent.filter((f) => f.type === 'expense');
  const listTitle =
    filter === 'income' ? t('dashboard.onlyIncome') : filter === 'expense' ? t('dashboard.onlyExpense') : isThisMonth ? t('dashboard.listAll') : t('dashboard.listOf', { month: formatMonthTitle(month, locale) });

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

      {!summary && !loadErr && <Loading />}

      {/* Hidden until the first load ends, so "no entries yet" never shows while waiting. */}
      <div className="dash-body" hidden={!summary && !loadErr}>
        {summary && (
          <div className="dash-side">
            <Summary s={summary} month={month} filter={filter} onFilter={setFilter} />
            {!phone && <MonthTree m={summary} home />}
          </div>
        )}

        <div className="dash-main">
          {often.length > 0 && (
            <section className="home-frequent">
              <h2>{t('entry.frequentHint')}</h2>
              <FrequentChips items={often} onPick={(preset) => setForm({ preset })} />
            </section>
          )}
          <QuickAdd defaultDate={defaultDate} frequent={frequent} onSaved={(e, withNote) => saved(e, withNote, true)} />

          <div className="list-head">
            <h2>{listTitle}</h2>
            {filter !== 'all' && (
              <button type="button" className="btn btn-link" onClick={() => setFilter('all')}>
                {t('dashboard.showAll')}
              </button>
            )}
            {entries.length > 0 && <span className="list-hint">{t('dashboard.tapHint')}</span>}
            {arranged && (
              <button type="button" className="btn btn-link list-reset" onClick={() => arrange([])}>
                {t('arrange.byDate')}
              </button>
            )}
            <ListMenu
              items={[
                { icon: 'copy', label: t('copy.open'), run: () => setCopying(true) },
                { icon: 'download', label: t('export.open'), run: () => setExporting(true) },
                ...(arranged ? [{ icon: 'reset' as const, label: t('arrange.byDate'), run: () => arrange([]) }] : []),
              ]}
            />
          </div>

          {days.length === 0 && (
            <p className="card empty day-empty">{filter === 'income' ? t('dashboard.emptyIncome') : filter === 'expense' ? t('dashboard.emptyExpense') : t('dashboard.emptyAll')}</p>
          )}
          {days.map((d) => (
            <section key={d.date} className="day">
              <div className="day-head">
                <h3>{dayName(d.date)}</h3>
                <span>
                  {d.expense > 0
                    ? t('dashboard.daySpent', { amount: formatMoneyShort(d.expense, locale) })
                    : t('dashboard.dayGot', { amount: formatMoneyShort(d.income, locale) })}
                </span>
              </div>
              <div className="card list-card">
                <EntryRows entries={d.entries} focusId={focusId} onEdit={(entry) => setForm({ entry })} onArrange={arrange} onBin={(e) => void drop(e)} />
              </div>
            </section>
          ))}
        </div>
        {/* after the list on phones, so the entries stay within reach */}
        {phone && summary && <MonthTree m={summary} home />}
      </div>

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
          preset={form.preset}
          frequent={frequent}
          defaultDate={defaultDate}
          onDelete={(e) => void remove(e)}
          onClose={() => setForm(null)}
          onSaved={(e, withNote) => {
            setForm(null);
            saved(e, withNote, !form.entry);
          }}
        />
      )}
    </div>
  );
}
