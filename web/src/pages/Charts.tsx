import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, useErrorText } from '../components/common';
import { useLocale } from '../i18n';
import { api, type MonthSummary } from '../lib/api';
import { formatMoney, formatMonthAxis, formatMonthTitle, type Locale } from '../lib/format';

// Categorical slots 1 & 2 of a CVD-validated palette (blue / orange), in fixed order.
const INCOME_COLOR = 'var(--series-income)';
const EXPENSE_COLOR = 'var(--series-expense)';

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
    <div className="month-detail" aria-live="polite">
      <strong>{t('charts.selected', { month: formatMonthTitle(m.month, locale) })}</strong>
      <dl>
        <div>
          <dt>
            <span className="swatch" style={{ background: INCOME_COLOR }} aria-hidden="true" />
            {t('dashboard.income')}
          </dt>
          <dd>{formatMoney(m.income, locale)}</dd>
        </div>
        <div>
          <dt>
            <span className="swatch" style={{ background: EXPENSE_COLOR }} aria-hidden="true" />
            {t('dashboard.expense')}
          </dt>
          <dd>{formatMoney(m.expense, locale)}</dd>
        </div>
        <div className={negative ? 'negative' : ''}>
          <dt>{t('dashboard.balance')}</dt>
          <dd>
            {negative && <span aria-hidden="true">▼ </span>}
            {formatMoney(m.balance, locale)}
            {negative && <span className="sr-only"> ({t('dashboard.negative')})</span>}
          </dd>
        </div>
      </dl>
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

  return (
    <div className="charts-page">
      <div className="charts-head">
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
      {!data && !err && <p className="muted">{t('common.loading')}</p>}

      {data && (
        <section className="card chart-card">
          <p className="muted small">{t('charts.tapHint')}</p>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                barGap={2}
                barCategoryGap="22%"
                margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
                onClick={(state) => {
                  const idx = state?.activeTooltipIndex;
                  if (idx !== undefined && idx !== null) setSelected(data[Number(idx)]?.month ?? null);
                }}
              >
                <CartesianGrid vertical={false} stroke="var(--grid)" />
                <XAxis dataKey="month" tickFormatter={(m: string) => formatMonthAxis(m, locale)} tick={{ fill: 'var(--text-2)', fontSize: 12 }} axisLine={{ stroke: 'var(--grid)' }} tickLine={false} interval={0} />
                <YAxis tickFormatter={(v: number) => compactBaht(v, locale)} tick={{ fill: 'var(--text-2)', fontSize: 12 }} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  cursor={{ fill: 'var(--hover)' }}
                  labelFormatter={(m) => formatMonthTitle(String(m), locale)}
                  formatter={(v) => formatMoney(Number(v), locale)}
                  contentStyle={{ borderRadius: 8, border: '1px solid var(--border)', color: 'var(--text-1)' }}
                />
                <Legend itemSorter={(item) => (item.dataKey === 'income' ? 0 : 1)} formatter={(v) => <span style={{ color: 'var(--text-1)' }}>{v}</span>} />
                <Bar dataKey="income" name={t('dashboard.income')} fill={INCOME_COLOR} radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="expense" name={t('dashboard.expense')} fill={EXPENSE_COLOR} radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          {sel && <MonthDetail m={sel} />}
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
