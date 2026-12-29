import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Alert, Field, useErrorText } from '../components/common';
import { DateField } from '../components/DateField';
import { useDragSort } from '../components/useDragSort';
import { Icon } from '../components/Icon';
import { useLocale } from '../i18n';
import { api, ApiError, noteUrl, type SavingsDeposit, type SavingsGoal, type SavingsOverview } from '../lib/api';
import { useCheckNotes, useGoneNotes } from '../lib/liveNotes';
import { useAuth } from '../auth';
import { addDays, addMonths, amountToInput, currentMonth, formatDate, formatMoney, formatMonthTitle, monthName, parseAmount, todayIso, yearFirst, yearOption } from '../lib/format';
import { monthlyPlan, type MonthlyPlan } from '../lib/savings';
import { notify } from '../lib/notify';
import { BusyButton, Loading } from '../components/Loading';
import { askConfirm } from '../lib/confirm';
import { mergeOrder } from '../lib/reorder';

const pct = (progress: number) => Math.floor(progress * 100);

/** Runs saves one after the other, so the last order made is the one kept. */
function useQueue() {
  const last = useRef<Promise<unknown>>(Promise.resolve());
  return (job: () => Promise<unknown>) => {
    last.current = last.current.then(job);
  };
}

/** Says what the handles do, and offers the way back once something was arranged. */
function ArrangeNote({ hint, arranged, onReset }: { hint: string; arranged: boolean; onReset(): void }) {
  const { t } = useTranslation();
  return (
    <p className="arrange-note">
      <span>
        <Icon name="grip" size={16} /> {hint}
      </span>
      {arranged && (
        <button type="button" className="btn btn-link" onClick={onReset}>
          {t('arrange.byDate')}
        </button>
      )}
    </p>
  );
}

/** Modal dialog; on phones the CSS turns it into a bottom sheet. */
function Sheet({ title, onClose, children }: { title: string; onClose(): void; children: (close: () => void) => ReactNode }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} className="modal sheet" onClose={onClose} aria-labelledby="savings-sheet-title">
      <div className="sheet-handle" aria-hidden="true" />
      <div className="modal-head">
        <h2 id="savings-sheet-title">{title}</h2>
        <button type="button" className="btn icon-btn" aria-label={t('common.close')} onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      {children(close)}
    </dialog>
  );
}

function useAmountField(initial = '') {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial);
  const [err, setErr] = useState<string>();
  return {
    value,
    setValue,
    err,
    /** Satang, or null after showing a field error. */
    read(): number | null {
      const satang = parseAmount(value);
      setErr(satang === null ? t(value.trim() ? 'field.FIELD_AMOUNT_FORMAT' : 'field.FIELD_REQUIRED') : undefined);
      return satang;
    },
  };
}

/** Month + year selects; the year shows in the user's era (BE in Thai) but the value stays 'YYYY-MM' CE. */
function MonthField({ id, value, onChange }: { id: string; value: string; onChange(month: string): void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [y, m] = value.split('-').map(Number);
  const thisYear = Number(currentMonth().slice(0, 4));
  const years: number[] = [];
  for (let yr = Math.min(y, thisYear); yr <= Math.max(y, thisYear + 30); yr++) years.push(yr);
  const set = (yy: number, mm: number) => onChange(`${yy}-${String(mm).padStart(2, '0')}`);
  const monthSelect = (
    <select key="m" id={id} aria-label={t('date.month')} value={m} onChange={(e) => set(y, Number(e.target.value))}>
      {Array.from({ length: 12 }, (_, i) => (
        <option key={i} value={i + 1}>
          {monthName(i, locale)}
        </option>
      ))}
    </select>
  );
  const yearSelect = (
    <select key="y" aria-label={t('date.year')} value={y} onChange={(e) => set(Number(e.target.value), m)}>
      {years.map((yr) => (
        <option key={yr} value={yr}>
          {yearOption(yr, locale)}
        </option>
      ))}
    </select>
  );
  return (
    <fieldset className="field date-field">
      <legend>{t('savings.targetMonth')}</legend>
      <div className={`date-selects month-selects${yearFirst(locale) ? ' year-first' : ''}`}>
        {yearFirst(locale) ? [yearSelect, monthSelect] : [monthSelect, yearSelect]}
      </div>
    </fieldset>
  );
}

/** One line telling how much to save per month (or that the month has passed). */
function PlanText({ plan, targetMonth }: { plan: MonthlyPlan; targetMonth: string }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const month = formatMonthTitle(targetMonth, locale);
  if (plan.overdue)
    return (
      <span className="plan-text plan-overdue">
        <span aria-hidden="true">▲ </span>
        {t('savings.planOverdue', { month, amount: formatMoney(plan.perMonth, locale) })}
      </span>
    );
  return (
    <span className="plan-text">
      {t('savings.planPerMonth', { amount: formatMoney(plan.perMonth, locale) })}{' '}
      <span className="muted">{t('savings.planMonths', { count: plan.monthsLeft, month })}</span>
    </span>
  );
}

/** Create or edit a goal: a name, a target and, optionally, the month to reach it by. */
function GoalForm({ goal, onSaved, onClose }: { goal?: SavingsGoal; onSaved(): void; onClose(): void }) {
  const { t } = useTranslation();
  const { error, field } = useErrorText();
  const [name, setName] = useState(goal?.name ?? '');
  const target = useAmountField(goal ? amountToInput(goal.targetAmount) : '');
  const [hasMonth, setHasMonth] = useState(!!goal?.targetMonth);
  const [month, setMonth] = useState(goal?.targetMonth ?? addMonths(currentMonth(), 11));
  const [err, setErr] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const typedTarget = parseAmount(target.value);
  const preview = hasMonth && typedTarget !== null ? monthlyPlan(goal?.saved ?? 0, typedTarget, month, currentMonth()) : null;

  return (
    <Sheet title={goal ? t('savings.editGoal') : t('savings.newGoal')} onClose={onClose}>
      {(close) => {
        async function submit(e: FormEvent) {
          e.preventDefault();
          setErr(null);
          const satang = target.read();
          if (satang === null) return;
          setPending(true);
          try {
            const body = { name: name.trim(), target_amount: satang, target_month: hasMonth ? month : null };
            if (goal) await api.updateGoal(goal.id, body);
            else await api.createGoal(body);
            notify.success(t(goal ? 'notice.goalUpdated' : 'notice.goalAdded', { name: body.name }));
            onSaved();
            close();
          } catch (x) {
            setErr(x);
          } finally {
            setPending(false);
          }
        }
        const hasFieldErr = err instanceof ApiError && Object.keys(err.fields).length > 0;
        return (
          <form onSubmit={submit} noValidate>
            {!!err && !hasFieldErr && <Alert>{error(err)}</Alert>}
            <Field id="goal-name" label={t('savings.goalName')} name="name" required maxLength={100} autoComplete="off" placeholder={t('savings.goalNamePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} error={field(err, 'name')} />
            <Field id="goal-target" label={t('savings.target')} name="target_amount" className="amount-input" required inputMode="decimal" autoComplete="off" placeholder="0.00" value={target.value} onChange={(e) => target.setValue(e.target.value)} onCalc={target.setValue} error={target.err ?? field(err, 'target_amount')} />
            <label className="check-row">
              <input type="checkbox" checked={hasMonth} onChange={(e) => setHasMonth(e.target.checked)} />
              {t('savings.setMonth')}
            </label>
            {hasMonth && (
              <>
                <MonthField id="goal-month" value={month} onChange={setMonth} />
                {field(err, 'target_month') && <small className="field-error">{field(err, 'target_month')}</small>}
                <p className="plan-preview" aria-live="polite">
                  {preview ? (
                    <PlanText plan={preview} targetMonth={month} />
                  ) : (
                    <span className="muted">{typedTarget === null ? t('savings.planNeedTarget') : t('savings.planReached')}</span>
                  )}
                </p>
              </>
            )}
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={close}>
                {t('common.cancel')}
              </button>
              <BusyButton className="btn btn-primary" pending={pending}>
                {pending ? t('common.saving') : t('common.save')}
              </BusyButton>
            </div>
          </form>
        );
      }}
    </Sheet>
  );
}

/** Put money into a goal, or edit one earlier deposit. */
function DepositForm({
  goal,
  deposit,
  onSaved,
  onClose,
}: {
  goal: SavingsGoal;
  deposit?: SavingsDeposit;
  onSaved(): void;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error, field } = useErrorText();
  const amount = useAmountField(deposit ? amountToInput(deposit.amount) : '');
  const [date, setDate] = useState(deposit?.occurredOn ?? todayIso());
  const [err, setErr] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const today = todayIso();
  const yesterday = addDays(today, -1);
  const remaining = goal.targetAmount - goal.saved;

  return (
    <Sheet title={deposit ? t('savings.editDeposit') : t('savings.depositTo', { name: goal.name })} onClose={onClose}>
      {(close) => {
        async function submit(e: FormEvent) {
          e.preventDefault();
          setErr(null);
          const satang = amount.read();
          if (satang === null) return;
          setPending(true);
          try {
            const body = { amount: satang, occurred_on: date };
            if (deposit) await api.updateDeposit(deposit.id, body);
            else await api.createDeposit(goal.id, body);
            notify.success(t(deposit ? 'notice.depositUpdated' : 'notice.depositAdded', { amount: formatMoney(satang, locale), name: goal.name }));
            onSaved();
            close();
          } catch (x) {
            setErr(x);
          } finally {
            setPending(false);
          }
        }
        const hasFieldErr = err instanceof ApiError && Object.keys(err.fields).length > 0;
        return (
          <form onSubmit={submit} noValidate>
            {!!err && !hasFieldErr && <Alert>{error(err)}</Alert>}
            <Field
              id="dep-amount"
              label={t('entry.amount')}
              name="amount"
              className="amount-input"
              required
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount.value}
              onChange={(e) => amount.setValue(e.target.value)}
              onCalc={amount.setValue}
              error={amount.err ?? field(err, 'amount')}
              hint={!deposit && remaining > 0 ? t('savings.remaining', { amount: formatMoney(remaining, locale) }) : undefined}
            />
            <div className="date-chips" role="group" aria-label={t('entry.quickDate')}>
              <button type="button" className={`chip ${date === today ? 'active' : ''}`} aria-pressed={date === today} onClick={() => setDate(today)}>
                {t('entry.today')}
              </button>
              <button type="button" className={`chip ${date === yesterday ? 'active' : ''}`} aria-pressed={date === yesterday} onClick={() => setDate(yesterday)}>
                {t('entry.yesterday')}
              </button>
            </div>
            <DateField id="dep-date" value={date} onChange={setDate} />
            {field(err, 'occurred_on') && <small className="field-error">{field(err, 'occurred_on')}</small>}
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={close}>
                {t('common.cancel')}
              </button>
              <BusyButton className="btn btn-primary" pending={pending}>
                {pending ? t('common.saving') : t('common.save')}
              </BusyButton>
            </div>
          </form>
        );
      }}
    </Sheet>
  );
}

/** Deposit history of one goal, with edit, delete and an order of its own within each day. */
function History({ goal, onChanged, onClose }: { goal: SavingsGoal; onChanged(): void; onClose(): void }) {
  const { t } = useTranslation();
  const { sso } = useAuth();
  const locale = useLocale();
  const { error } = useErrorText();
  const [deposits, setDeposits] = useState<SavingsDeposit[] | null>(null);
  const gone = useGoneNotes();
  useCheckNotes(!!sso, deposits?.map((d) => d.noteId) ?? []);
  const [current, setCurrent] = useState(goal);
  const [err, setErr] = useState<unknown>(null);
  const [editing, setEditing] = useState<SavingsDeposit | null>(null);
  /** Just dropped on the bin; undone from inside the dialog, which covers the usual notices. */
  const [dropped, setDropped] = useState<SavingsDeposit | null>(null);
  const queue = useQueue();

  const load = useCallback(async () => {
    try {
      const r = await api.deposits(goal.id);
      setDeposits(r.deposits);
      setCurrent(r.goal);
    } catch (x) {
      setErr(x);
    }
  }, [goal.id]);

  useEffect(() => {
    void load();
  }, [load]);

  /** `ids` is the new order; none puts it back. */
  function arrange(ids: string[]) {
    const next = ids.length ? mergeOrder(deposits ?? [], ids).map((d, i) => ({ ...d, position: i + 1 })) : [];
    if (next.length) setDeposits(next);
    queue(async () => {
      try {
        await api.arrangeDeposits(goal.id, next.map((d) => d.id));
        if (!next.length) await load();
      } catch (x) {
        await load();
        setErr(x);
      }
    });
  }

  async function drop(d: SavingsDeposit) {
    setErr(null);
    setDeposits((list) => list && list.filter((x) => x.id !== d.id));
    try {
      await api.deleteDeposit(d.id);
      setDropped(d);
    } catch (x) {
      setErr(x);
    }
    await load();
    onChanged();
  }

  async function restore(d: SavingsDeposit) {
    setDropped(null);
    try {
      await api.restoreDeposit(d.id);
    } catch (x) {
      setErr(x);
    }
    await load();
    onChanged();
  }

  const sort = useDragSort({
    items: deposits ?? [],
    nameOf: (d) => formatMoney(d.amount, locale),
    groupOf: (d) => d.occurredOn,
    onArrange: arrange,
    onBin: (d) => void drop(d),
    inDialog: true,
  });
  const summary = (d: SavingsDeposit) => (
    <>
      <span className="entry-icon" aria-hidden="true">+</span>
      <div className="entry-main">
        <span className="entry-name">{formatMoney(d.amount, locale)}</span>
        <span className="entry-date">{formatDate(d.occurredOn, locale)}</span>
      </div>
    </>
  );

  async function remove(d: SavingsDeposit) {
    const ok = await askConfirm({
      title: t('confirm.deleteDeposit'),
      message: t('savings.confirmDeleteDeposit', { amount: formatMoney(d.amount, locale) }),
      confirmLabel: t('dashboard.delete'),
    });
    if (!ok) return;
    try {
      await api.deleteDeposit(d.id);
      notify.success(t('notice.depositDeleted', { amount: formatMoney(d.amount, locale) }));
      await load();
      onChanged();
    } catch (x) {
      setErr(x);
    }
  }

  return (
    <>
      <Sheet title={t('savings.historyOf', { name: goal.name })} onClose={onClose}>
        {() => (
          <>
            {!!err && <Alert>{error(err)}</Alert>}
            <p className="muted" style={{ marginTop: 0 }}>
              {t('savings.savedOf', { saved: formatMoney(current.saved, locale), target: formatMoney(current.targetAmount, locale) })}
            </p>
            {!!deposits?.length && <ArrangeNote hint={t('arrange.hint')} arranged={deposits.some((d) => d.position !== null)} onReset={() => arrange([])} />}
            {dropped && (
              <p className="undo-line" role="status">
                {t('notice.depositDeleted', { amount: formatMoney(dropped.amount, locale) })}
                <button type="button" className="btn btn-link" onClick={() => void restore(dropped)}>
                  {t('dashboard.undo')}
                </button>
              </p>
            )}
            {!deposits ? (
              <Loading />
            ) : deposits.length === 0 ? (
              <p className="muted">{t('savings.noDeposits')}</p>
            ) : (
              <ul ref={sort.list} className={`entries savings-history${sort.listClass}`}>
                {deposits.map((d, i) => {
                  const amountText = formatMoney(d.amount, locale);
                  return (
                    <li key={d.id} className={`entry has-grip entry-income${sort.itemClass(i)}`} {...sort.item(i)}>
                      {sort.grip(d, i)}
                      {summary(d)}
                      <div className="entry-actions">
                        {sso && d.noteId && !gone.has(d.noteId) && (
                          <a className="btn icon-btn-sm" href={noteUrl(sso.appUrl, d.noteId)} aria-label={t('savings.depositNote')} title={t('savings.depositNote')}>
                            <Icon name="notes" size={16} />
                          </a>
                        )}
                        <button type="button" className="btn icon-btn-sm" aria-label={t('savings.editDepositLabel', { amount: amountText })} onClick={() => setEditing(d)}>
                          <Icon name="edit" size={16} />
                        </button>
                        <button type="button" className="btn icon-btn-sm danger" aria-label={t('savings.deleteDepositLabel', { amount: amountText })} onClick={() => void remove(d)}>
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {sort.overlay((d) => ({ className: 'entry-income', content: summary(d) }))}
          </>
        )}
      </Sheet>
      {editing && (
        <DepositForm
          goal={current}
          deposit={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            void load();
            onChanged();
          }}
        />
      )}
    </>
  );
}

function GoalCard({
  goal,
  grip,
  className,
  style,
  onDeposit,
  onHistory,
  onEdit,
  onDelete,
  onTodo,
}: {
  goal: SavingsGoal;
  /** The handle that arranges it. */
  grip: ReactNode;
  className: string;
  style?: CSSProperties;
  onDeposit(): void;
  onHistory(): void;
  onEdit(): void;
  onDelete(): void;
  onTodo(): void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { sso } = useAuth();
  const gone = useGoneNotes();
  const noteId = goal.noteId && !gone.has(goal.noteId) ? goal.noteId : null;
  const reached = goal.saved >= goal.targetAmount;
  const remaining = goal.targetAmount - goal.saved;
  return (
    <li className={`card goal-card${className}`} style={style}>
      <div className="goal-head">
        {grip}
        {/* React escapes text, so user-entered names can't inject HTML. */}
        <h3 className="goal-name">{goal.name}</h3>
        <div className="entry-actions">
          <button type="button" className="btn icon-btn-sm" aria-label={t('savings.editGoalLabel', { name: goal.name })} onClick={onEdit}>
            <Icon name="edit" size={16} />
          </button>
          <button type="button" className="btn icon-btn-sm danger" aria-label={t('savings.deleteGoalLabel', { name: goal.name })} onClick={onDelete}>
            <Icon name="trash" size={16} />
          </button>
        </div>
      </div>
      <div className="goal-figures">
        <span className="goal-saved">{formatMoney(goal.saved, locale)}</span>
        <span className="muted"> / {formatMoney(goal.targetAmount, locale)}</span>
      </div>
      <div className="meter goal-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct(goal.progress))} aria-label={t('savings.progressOf', { name: goal.name })}>
        <span style={{ width: `${Math.min(100, pct(goal.progress))}%` }} />
      </div>
      <div className="goal-status">
        {reached ? (
          <span className="badge-reached">✓ {t('savings.reached')}</span>
        ) : (
          <span className="muted small">{t('savings.remaining', { amount: formatMoney(remaining, locale) })}</span>
        )}
        <strong className="num">{pct(goal.progress)}%</strong>
      </div>
      {goal.plan && goal.targetMonth && <PlanText plan={goal.plan} targetMonth={goal.targetMonth} />}
      {sso && noteId && (
        <a className="btn btn-link btn-sm goal-todo" href={noteUrl(sso.appUrl, noteId)}>
          <Icon name="notes" size={16} />
          {t('savings.openTodo')}
        </a>
      )}
      {sso && !noteId && goal.plan && !goal.plan.overdue && (
        <button type="button" className="btn btn-link btn-sm goal-todo" onClick={onTodo}>
          <Icon name="notes" size={16} />
          {t('savings.makeTodo')}
        </button>
      )}
      <div className="goal-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onHistory}>
          {t('savings.history')}
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={onDeposit}>
          <Icon name="plus" size={16} />
          {t('savings.deposit')}
        </button>
      </div>
    </li>
  );
}

type Dialog =
  | { kind: 'goal'; goal?: SavingsGoal }
  | { kind: 'deposit'; goal: SavingsGoal }
  | { kind: 'history'; goal: SavingsGoal };

export function Savings() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { sso } = useAuth();
  const { error } = useErrorText();
  const [data, setData] = useState<SavingsOverview | null>(null);
  useCheckNotes(!!sso, data?.goals.map((g) => g.noteId) ?? []);
  const [err, setErr] = useState<unknown>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const queue = useQueue();

  const load = useCallback(async () => {
    setErr(null);
    try {
      setData(await api.savingsGoals());
    } catch (x) {
      setErr(x);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** The person confirms first: this writes a new to-do list into their note_me account. */
  async function makeTodo(g: SavingsGoal) {
    if (!g.plan) return;
    const ok = await askConfirm({
      title: t('confirm.makeTodo'),
      message: t('savings.confirmTodo', { name: g.name, count: g.plan.monthsLeft, amount: formatMoney(g.plan.perMonth, locale) }),
      confirmLabel: t('confirm.makeTodoYes'),
      tone: 'info',
    });
    if (!ok) return;
    try {
      const { goal } = await api.goalTodo(g.id);
      notify.success(t('notice.todoMade', { name: g.name }), {
        ...(sso && goal.noteId ? { action: { label: t('notice.open'), run: () => window.location.assign(noteUrl(sso.appUrl, goal.noteId!)) } } : {}),
      });
      await load();
    } catch (x) {
      setErr(x);
    }
  }

  async function removeGoal(g: SavingsGoal) {
    const ok = await askConfirm({
      title: t('confirm.deleteGoal'),
      message: t('savings.confirmDeleteGoal', { name: g.name }),
      confirmLabel: t('dashboard.delete'),
    });
    if (!ok) return;
    try {
      await api.deleteGoal(g.id);
      notify.success(t('notice.goalDeleted', { name: g.name }));
      await load();
    } catch (x) {
      setErr(x);
    }
  }

  /** `ids` is the new order; none puts it back. */
  function arrange(ids: string[]) {
    const next = data && ids.length ? mergeOrder(data.goals, ids).map((g, i) => ({ ...g, position: i + 1 })) : [];
    if (next.length) setData((d) => d && { ...d, goals: next });
    queue(async () => {
      try {
        await api.arrangeGoals(next.map((g) => g.id));
        if (!next.length) await load();
      } catch (x) {
        notify.error(error(x), { title: t('notice.arrangeFailed') });
        await load();
      }
    });
  }

  /** Dropped on the bin: gone at once, with a way back instead of a question first. */
  async function drop(g: SavingsGoal) {
    setData((d) => d && { ...d, goals: d.goals.filter((x) => x.id !== g.id) });
    try {
      await api.deleteGoal(g.id);
      // Its whole history goes with it, so the way back stays longer than for one entry.
      notify.success(t('notice.goalDeleted', { name: g.name }), { duration: 15_000, action: { label: t('dashboard.undo'), run: () => void restore(g) } });
    } catch (x) {
      notify.error(error(x), { title: t('notice.deleteFailed') });
    }
    await load();
  }

  async function restore(g: SavingsGoal) {
    try {
      await api.restoreGoal(g.id);
      notify.success(t('notice.goalRestored', { name: g.name }));
    } catch (x) {
      notify.error(error(x), { title: t('notice.restoreFailed') });
    }
    await load();
  }

  const goals = data?.goals ?? [];
  const sort = useDragSort({ items: goals, nameOf: (g) => g.name, onArrange: arrange, onBin: (g) => void drop(g), grid: true });

  const close = () => setDialog(null);

  return (
    <div className="savings-page">
      <div className="page-head">
        <h1>{t('savings.title')}</h1>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'goal' })}>
          <Icon name="plus" size={18} />
          {t('savings.newGoal')}
        </button>
      </div>

      {!!err && (
        <Alert>
          {error(err)}{' '}
          <button type="button" className="btn btn-link" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </Alert>
      )}
      {!data && !err && <Loading />}

      {data && (
        <>
          <section className="hero" aria-live="polite">
            <div className="card stat stat-balance">
              <span className="stat-label">{t('savings.totalSaved')}</span>
              <span className="stat-value">{formatMoney(data.totals.saved, locale)}</span>
              {data.goals.length > 0 && <span className="stat-note">{t('savings.ofTarget', { pct: pct(data.totals.progress) })}</span>}
            </div>
            <div className="card stat">
              <span className="stat-label">{t('savings.totalTarget')}</span>
              <span className="stat-value">{formatMoney(data.totals.target, locale)}</span>
              <span className="stat-note">{t('savings.goalCount', { count: data.goals.length })}</span>
            </div>
            <div className="card stat">
              <span className="stat-label">{t('savings.perMonthTotal')}</span>
              <span className="stat-value">{data.totals.perMonth > 0 ? formatMoney(data.totals.perMonth, locale) : '—'}</span>
              <span className="stat-note">{data.totals.perMonth > 0 ? t('savings.perMonthNote') : t('savings.perMonthNone')}</span>
            </div>
          </section>

          {data.goals.length === 0 ? (
            <section className="card savings-empty">
              <p>{t('savings.empty')}</p>
              <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'goal' })}>
                <Icon name="plus" size={18} />
                {t('savings.newGoal')}
              </button>
            </section>
          ) : (
            <>
              <ArrangeNote hint={t('arrange.hintGoals')} arranged={goals.some((g) => g.position !== null)} onReset={() => arrange([])} />
              <ul ref={sort.list} className={`goal-list${sort.listClass}`}>
                {goals.map((g, i) => (
                  <GoalCard
                    key={g.id}
                    goal={g}
                    grip={sort.grip(g, i)}
                    className={sort.itemClass(i)}
                    {...sort.item(i)}
                    onDeposit={() => setDialog({ kind: 'deposit', goal: g })}
                    onHistory={() => setDialog({ kind: 'history', goal: g })}
                    onEdit={() => setDialog({ kind: 'goal', goal: g })}
                    onDelete={() => void removeGoal(g)}
                    onTodo={() => void makeTodo(g)}
                  />
                ))}
              </ul>
              {sort.overlay((g) => ({
                className: 'entry-income',
                content: (
                  <>
                    <span className="entry-main">
                      <span className="entry-name">{g.name}</span>
                    </span>
                    <span className="entry-amount">{formatMoney(g.saved, locale)}</span>
                  </>
                ),
              }))}
            </>
          )}

          <p className="muted small">
            {t('savings.separateNote')} <Link to="/sakura?tree=savings">{t('savings.seeTree')}</Link>
          </p>
        </>
      )}

      {dialog?.kind === 'goal' && <GoalForm goal={dialog.goal} onClose={close} onSaved={() => void load()} />}
      {dialog?.kind === 'deposit' && <DepositForm goal={dialog.goal} onClose={close} onSaved={() => void load()} />}
      {dialog?.kind === 'history' && <History goal={dialog.goal} onClose={close} onChanged={() => void load()} />}
    </div>
  );
}
