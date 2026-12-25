import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, useErrorText } from '../components/common';
import { Icon } from '../components/Icon';
import { SakuraTree } from '../components/SakuraTree';
import { useLocale } from '../i18n';
import { api, type MonthSummary, type SavingsOverview } from '../lib/api';
import { formatMoney, formatMonthTitle } from '../lib/format';
import { sakuraLevel, sakuraStage, savingsLevel, savingsStage, type SakuraStage } from '../lib/sakura';

const STAGE_CLASS: Record<SakuraStage, string> = { empty: 'stage-bloom', full: 'stage-bloom', bloom: 'stage-bloom', fall: 'stage-fall', bare: 'stage-bare' };

const keptPct = (m: MonthSummary) => (m.income > 0 ? Math.round((m.balance / m.income) * 100) : 0);

type TreeKind = 'ledger' | 'savings';

/** Income − expense tree: one per month, last 6 months. */
function LedgerTree() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error } = useErrorText();
  const [months, setMonths] = useState<MonthSummary[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    api
      .monthly(6)
      .then((r) => {
        setMonths(r.months);
        setIdx(r.months.length - 1);
      })
      .catch(setErr);
  }, []);

  const m = months?.[idx];
  const stage = m ? sakuraStage(m.income, m.expense) : 'empty';
  const level = m ? sakuraLevel(m.income, m.expense) : null;
  const stageName = t(`sakura.stage.${stage}`);

  return (
    <>
      {months && m && (
        <nav className="month-bar" aria-label={t('dashboard.monthNav')} style={{ marginBottom: '1rem' }}>
          <button type="button" className="btn btn-ghost icon-btn" aria-label={t('dashboard.prevMonth')} disabled={idx === 0} onClick={() => setIdx(idx - 1)}>
            <Icon name="prev" />
          </button>
          <span className="month-title" style={{ fontSize: '1.1rem', fontWeight: 600 }}>
            {formatMonthTitle(m.month, locale)}
          </span>
          <button type="button" className="btn btn-ghost icon-btn" aria-label={t('dashboard.nextMonth')} disabled={idx === months.length - 1} onClick={() => setIdx(idx + 1)}>
            <Icon name="next" />
          </button>
        </nav>
      )}

      {!!err && <Alert>{error(err)}</Alert>}
      {!months && !err && <p className="muted">{t('common.loading')}</p>}

      {months && m && (
        <div className="sakura-body">
          <section className="sakura-scene-card">
            <SakuraTree level={level} label={t('sakura.sceneLabel', { month: formatMonthTitle(m.month, locale), stage: stageName })} />
            <span className={`sakura-badge ${STAGE_CLASS[stage]}`} aria-hidden="true">
              {stage === 'bare' && '▼ '}
              {stageName}
            </span>
          </section>

          <div className="sakura-side">
            <section className="card sakura-status" aria-live="polite">
              <div className="row">
                <span className={`stage ${STAGE_CLASS[stage]}`}>
                  {stage === 'bare' && <span aria-hidden="true">▼ </span>}
                  {stageName}
                </span>
                <span className="num" style={{ color: 'var(--on-grad-muted)' }}>
                  {t('sakura.kept', { pct: keptPct(m) })}
                </span>
              </div>
              <p>{t(`sakura.text.${stage}`)}</p>
              <div className="row num">
                <span>
                  {t('dashboard.income')} <strong className="amount-income">{formatMoney(m.income, locale)}</strong>
                </span>
                <span>
                  {t('dashboard.expense')} <strong className="amount-expense">{formatMoney(m.expense, locale)}</strong>
                </span>
              </div>
              <div className="meter" aria-hidden="true">
                <span style={{ width: `${Math.round((level ?? 0) * 100)}%` }} />
              </div>
            </section>

            <section className="card">
              <h2>{t('sakura.history')}</h2>
              <div className="month-picks">
                {months.map((mm, i) => {
                  const st = sakuraStage(mm.income, mm.expense);
                  return (
                    <button key={mm.month} type="button" className={`month-pick ${i === idx ? 'active' : ''}`} aria-pressed={i === idx} onClick={() => setIdx(i)}>
                      <strong>{formatMonthTitle(mm.month, locale)}</strong>
                      <span className="muted small">
                        {st === 'bare' && '▼ '}
                        {t(`sakura.stage.${st}`)} · {t('sakura.kept', { pct: keptPct(mm) })}
                      </span>
                      <span className="meter" aria-hidden="true">
                        <span style={{ width: `${Math.round((sakuraLevel(mm.income, mm.expense) ?? 0) * 100)}%` }} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
            <p className="muted small" style={{ margin: 0 }}>
              {t('sakura.howItWorks')}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

const ALL = 'all';

/** Savings tree: one per goal (or all goals together), blooming toward the target. */
function SavingsTree() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error } = useErrorText();
  const [data, setData] = useState<SavingsOverview | null>(null);
  const [pick, setPick] = useState<string>(ALL);
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    api.savingsGoals().then(setData).catch(setErr);
  }, []);

  if (err) return <Alert>{error(err)}</Alert>;
  if (!data) return <p className="muted">{t('common.loading')}</p>;

  const goal = data.goals.find((g) => g.id === pick);
  const name = goal ? goal.name : t('sakura.savings.allGoals');
  const saved = goal ? goal.saved : data.totals.saved;
  const target = goal ? goal.targetAmount : data.totals.target;
  const progress = goal ? goal.progress : data.totals.progress;
  const stage = savingsStage(saved, target);
  const level = savingsLevel(saved, target);
  const stageName = t(`sakura.savings.stage.${stage}`);
  const pctText = Math.floor(progress * 100);
  const remaining = target - saved;
  const options = [
    { id: ALL, label: t('sakura.savings.allGoals'), saved: data.totals.saved, target: data.totals.target, progress: data.totals.progress },
    ...data.goals.map((g) => ({ id: g.id, label: g.name, saved: g.saved, target: g.targetAmount, progress: g.progress })),
  ];

  return (
    <div className="sakura-body">
      <section className="sakura-scene-card">
        <SakuraTree level={stage === 'empty' ? null : level} label={t('sakura.savings.sceneLabel', { name, stage: stageName })} />
        <span className="sakura-badge stage-bloom" aria-hidden="true">
          {stage === 'reached' && '✓ '}
          {stageName}
        </span>
      </section>

      <div className="sakura-side">
        {data.goals.length === 0 ? (
          <section className="card sakura-status">
            <span className="stage stage-bloom">{stageName}</span>
            <p>{t('sakura.savings.noGoals')}</p>
            <Link to="/savings" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
              {t('savings.newGoal')}
            </Link>
          </section>
        ) : (
          <>
            <section className="card sakura-status" aria-live="polite">
              <div className="row">
                <span className="stage stage-bloom">
                  {stage === 'reached' && <span aria-hidden="true">✓ </span>}
                  {stageName}
                </span>
                <span className="num" style={{ color: 'var(--on-grad-muted)' }}>
                  {t('sakura.savings.progress', { pct: pctText })}
                </span>
              </div>
              <p>
                {/* React escapes text, so user-entered names can't inject HTML. */}
                <strong style={{ overflowWrap: 'anywhere' }}>{name}</strong> · {t(`sakura.savings.text.${stage}`)}
              </p>
              <div className="row num">
                <span>
                  {t('sakura.savings.saved')} <strong>{formatMoney(saved, locale)}</strong>
                </span>
                <span>
                  {t('sakura.savings.target')} <strong>{formatMoney(target, locale)}</strong>
                </span>
              </div>
              {remaining > 0 && <span className="small">{t('savings.remaining', { amount: formatMoney(remaining, locale) })}</span>}
              {goal?.plan && goal.targetMonth && (
                <span className="small">
                  {goal.plan.overdue
                    ? t('savings.planOverdue', { month: formatMonthTitle(goal.targetMonth, locale), amount: formatMoney(goal.plan.perMonth, locale) })
                    : `${t('savings.planPerMonth', { amount: formatMoney(goal.plan.perMonth, locale) })} ${t('savings.planMonths', { count: goal.plan.monthsLeft, month: formatMonthTitle(goal.targetMonth, locale) })}`}
                </span>
              )}
              {!goal && data.totals.perMonth > 0 && (
                <span className="small">{t('savings.planAllGoals', { amount: formatMoney(data.totals.perMonth, locale) })}</span>
              )}
              <div className="meter" aria-hidden="true">
                <span style={{ width: `${Math.round(level * 100)}%` }} />
              </div>
            </section>

            <section className="card">
              <h2>{t('sakura.savings.pickGoal')}</h2>
              <div className="month-picks">
                {options.map((o) => {
                  const st = savingsStage(o.saved, o.target);
                  return (
                    <button key={o.id} type="button" className={`month-pick ${o.id === pick ? 'active' : ''}`} aria-pressed={o.id === pick} onClick={() => setPick(o.id)}>
                      <strong style={{ overflowWrap: 'anywhere' }}>{o.label}</strong>
                      <span className="muted small">
                        {t(`sakura.savings.stage.${st}`)} · {Math.floor(o.progress * 100)}%
                      </span>
                      <span className="meter" aria-hidden="true">
                        <span style={{ width: `${Math.round(savingsLevel(o.saved, o.target) * 100)}%` }} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          {t('sakura.savings.howItWorks')}
        </p>
      </div>
    </div>
  );
}

export function Sakura() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const kind: TreeKind = params.get('tree') === 'savings' ? 'savings' : 'ledger';

  return (
    <div className="sakura-page">
      <div className="page-head">
        <h1>{t('sakura.title')}</h1>
        <div className="segmented tree-switch" role="group" aria-label={t('sakura.treeKind')}>
          {(['ledger', 'savings'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`seg ${kind === k ? 'active' : ''}`}
              aria-pressed={kind === k}
              onClick={() => setParams(k === 'savings' ? { tree: 'savings' } : {}, { replace: true })}
            >
              {t(`sakura.tree.${k}`)}
            </button>
          ))}
        </div>
      </div>
      {kind === 'ledger' ? <LedgerTree /> : <SavingsTree />}
    </div>
  );
}
