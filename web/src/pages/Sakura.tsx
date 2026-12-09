import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, useErrorText } from '../components/common';
import { Icon } from '../components/Icon';
import { SakuraTree } from '../components/SakuraTree';
import { useLocale } from '../i18n';
import { api, type MonthSummary } from '../lib/api';
import { formatMoney, formatMonthTitle } from '../lib/format';
import { sakuraLevel, sakuraStage, type SakuraStage } from '../lib/sakura';

const STAGE_CLASS: Record<SakuraStage, string> = { empty: 'stage-bloom', full: 'stage-bloom', bloom: 'stage-bloom', fall: 'stage-fall', bare: 'stage-bare' };

const keptPct = (m: MonthSummary) => (m.income > 0 ? Math.round((m.balance / m.income) * 100) : 0);

export function Sakura() {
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
  const level = m ? sakuraLevel(m.income, m.expense) : 0.3;
  const stageName = t(`sakura.stage.${stage}`);

  return (
    <div className="sakura-page">
      <div className="page-head">
        <h1>{t('sakura.title')}</h1>
        {months && m && (
          <nav className="month-bar" aria-label={t('dashboard.monthNav')}>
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
      </div>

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
                <span style={{ width: `${Math.round(level * 100)}%` }} />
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
                        <span style={{ width: `${Math.round(sakuraLevel(mm.income, mm.expense) * 100)}%` }} />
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
    </div>
  );
}
