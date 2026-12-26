import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, useErrorText } from '../components/common';
import { useLocale } from '../i18n';
import { api, type MonthSummary } from '../lib/api';
import { formatMoney, formatMonthAxis, formatMonthTitle, type Locale } from '../lib/format';
import { Loading } from '../components/Loading';

// Categorical slots 1 & 2 (blue / orange) stay fixed in both themes.
const INCOME_COLOR = 'var(--inc-line)';
const EXPENSE_COLOR = 'var(--exp-line)';

function compactBaht(satang: number, locale: Locale) {
  return new Intl.NumberFormat(locale === 'th' ? 'th-TH' : 'en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(satang / 100);
}

function MonthDetail({ m }: { m: MonthSummary }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const negative = m.balance < 0;
  return (
    <div className="month-detail num" aria-live="polite">
      <strong>{formatMonthTitle(m.month, locale)}</strong>
      <span>
        {t('dashboard.income')} {formatMoney(m.income, locale)}
      </span>
      <span>
        {t('dashboard.expense')} {formatMoney(m.expense, locale)}
      </span>
      <span className={negative ? 'negative' : ''}>
        {t('dashboard.balance')} {negative && <span aria-hidden="true">▼ </span>}
        {formatMoney(m.balance, locale)}
        {negative && ` ${t('dashboard.negative')}`}
      </span>
    </div>
  );
}

export function Charts() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error } = useErrorText();
  const [range, setRange] = useState<6 | 12>(6);
  const [data, setData] = useState<MonthSummary[] | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    setErr(null);
    api
      .monthly(range)
      .then((r) => {
        setData(r.months);
        setSelected(r.months[r.months.length - 1]?.month ?? null);
      })
      .catch(setErr);
  }, [range]);

  const sel = data?.find((m) => m.month === selected);
  const totals = data?.reduce((a, m) => ({ income: a.income + m.income, expense: a.expense + m.expense }), { income: 0, expense: 0 });
  const negMonths = data?.filter((m) => m.balance < 0) ?? [];

  return (
    <div className="charts-page">
      <div className="page-head">
        <h1>{t('charts.title')}</h1>
        <div className="segmented" role="group" aria-label={t('charts.range')}>
          {([6, 12] as const).map((n) => (
            <button key={n} type="button" aria-pressed={range === n} className={`seg ${range === n ? 'active' : ''}`} onClick={() => setRange(n)}>
              {n === 6 ? t('charts.last6') : t('charts.last12')}
            </button>
          ))}
        </div>
      </div>

      {!!err && <Alert>{error(err)}</Alert>}
      {!data && !err && <Loading />}

      {data && (
        <section className="card chart-card">
          <div className="chart-legend">
            <div className="legend-items">
              <span>
                <i className="swatch" style={{ background: INCOME_COLOR }} aria-hidden="true" />
                {t('dashboard.income')}
              </span>
              <span>
                <i className="swatch" style={{ background: EXPENSE_COLOR }} aria-hidden="true" />
                {t('dashboard.expense')}
              </span>
            </div>
            {sel && <MonthDetail m={sel} />}
          </div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data}
                margin={{ top: 8, right: 26, bottom: 0, left: 0 }}
                onClick={(state) => {
                  const idx = state?.activeTooltipIndex;
                  if (idx !== undefined && idx !== null) setSelected(data[Number(idx)]?.month ?? null);
                }}
              >
                <defs>
                  <linearGradient id="fill-income" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" style={{ stopColor: INCOME_COLOR, stopOpacity: 0.22 }} />
                    <stop offset="1" style={{ stopColor: INCOME_COLOR, stopOpacity: 0 }} />
                  </linearGradient>
                  <linearGradient id="fill-expense" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" style={{ stopColor: EXPENSE_COLOR, stopOpacity: 0.22 }} />
                    <stop offset="1" style={{ stopColor: EXPENSE_COLOR, stopOpacity: 0 }} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--line-3)" />
                <XAxis dataKey="month" tickFormatter={(m: string) => formatMonthAxis(m, locale)} tick={{ fill: 'var(--muted-2)', fontSize: 12 }} axisLine={{ stroke: 'var(--line)' }} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
                {/* Not zero-based on purpose: the rises and dips between months are what matters here. */}
                <YAxis domain={['auto', 'auto']} tickFormatter={(v: number) => compactBaht(v, locale)} tick={{ fill: 'var(--muted-2)', fontSize: 12 }} axisLine={false} tickLine={false} width={52} />
                {selected && <ReferenceLine x={selected} stroke="var(--accent-line)" strokeDasharray="4 4" />}
                <Tooltip
                  cursor={{ stroke: 'var(--line)' }}
                  labelFormatter={(m) => formatMonthTitle(String(m), locale)}
                  formatter={(v) => formatMoney(Number(v), locale)}
                  contentStyle={{ borderRadius: 12, border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)' }}
                />
                <Area type="linear" dataKey="income" name={t('dashboard.income')} stroke={INCOME_COLOR} strokeWidth={2.5} fill="url(#fill-income)" dot={{ r: 3, fill: 'var(--surface)', strokeWidth: 2 }} activeDot={{ r: 6 }} />
                <Area type="linear" dataKey="expense" name={t('dashboard.expense')} stroke={EXPENSE_COLOR} strokeWidth={2.5} fill="url(#fill-expense)" dot={{ r: 3, fill: 'var(--surface)', strokeWidth: 2 }} activeDot={{ r: 6 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="muted small" style={{ margin: '0.5rem 0 0' }}>
            {t('charts.tapHint')}
          </p>
        </section>
      )}

      {data && totals && (
        <section className="chart-stats">
          <div className="card stat">
            <span className="stat-label">{t('charts.totalIncome', { n: range })}</span>
            <span className="stat-value amount-income">{formatMoney(totals.income, locale)}</span>
          </div>
          <div className="card stat">
            <span className="stat-label">{t('charts.totalExpense', { n: range })}</span>
            <span className="stat-value amount-expense">{formatMoney(totals.expense, locale)}</span>
          </div>
          <div className="card stat">
            <span className="stat-label">{t('charts.negativeMonths')}</span>
            <span className="stat-value">{t('charts.monthsCount', { count: negMonths.length })}</span>
          </div>
        </section>
      )}

      {data && (
        <details className="card table-card">
          <summary>{t('charts.table')}</summary>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('charts.month')}</th>
                  <th scope="col">{t('dashboard.income')}</th>
                  <th scope="col">{t('dashboard.expense')}</th>
                  <th scope="col">{t('dashboard.balance')}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((m) => (
                  <tr key={m.month}>
                    <th scope="row">{formatMonthTitle(m.month, locale)}</th>
                    <td>{formatMoney(m.income, locale)}</td>
                    <td>{formatMoney(m.expense, locale)}</td>
                    <td className={m.balance < 0 ? 'negative' : ''}>
                      {m.balance < 0 && <span aria-hidden="true">▼ </span>}
                      {formatMoney(m.balance, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
