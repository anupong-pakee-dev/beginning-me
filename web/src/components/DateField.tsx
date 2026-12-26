import { useTranslation } from 'react-i18next';
import { useLocale } from '../i18n';
import { daysInMonth, displayYear, monthName, todayIso } from '../lib/format';

/**
 * Date picker that shows the year in the user's era (BE for Thai, CE for English).
 * Its value is always an ISO CE date — the BE year is converted back before it leaves here.
 * (A native <input type="date"> can't be forced to show Buddhist-era years.)
 */
export function DateField({ id, value, onChange, label }: { id: string; value: string; onChange(iso: string): void; label?: string }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [y, m, d] = value.split('-').map(Number);
  const thisYear = Number(todayIso().slice(0, 4));
  const years: number[] = [];
  for (let yr = Math.min(y, thisYear - 5); yr <= Math.max(y, thisYear + 1); yr++) years.push(yr);

  const set = (yy: number, mm: number, dd: number) => {
    const day = Math.min(dd, daysInMonth(yy, mm));
    onChange(`${yy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  };

  return (
    <fieldset className="field date-field">
      <legend id={`${id}-legend`}>{label ?? t('entry.date')}</legend>
      <div className="date-selects">
        <select id={id} aria-label={t('date.day')} value={d} onChange={(e) => set(y, m, Number(e.target.value))}>
          {Array.from({ length: daysInMonth(y, m) }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <select aria-label={t('date.month')} value={m} onChange={(e) => set(y, Number(e.target.value), d)}>
          {Array.from({ length: 12 }, (_, i) => (
            <option key={i} value={i + 1}>
              {monthName(i, locale)}
            </option>
          ))}
        </select>
        {/* option value = CE year, label = year in the user's era */}
        <select aria-label={t('date.year')} value={y} onChange={(e) => set(Number(e.target.value), m, d)}>
          {years.map((yr) => (
            <option key={yr} value={yr}>
              {displayYear(yr, locale)}
            </option>
          ))}
        </select>
      </div>
    </fieldset>
  );
}
