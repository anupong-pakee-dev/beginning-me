import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../i18n';
import { api, type Entry } from '../lib/api';
import { download, makeFiles, type ExportFormat } from '../lib/export';
import { layoutReport } from '../lib/export/draw';
import { buildReport, MAX_RANGE_DAYS, monthBounds, rangeDays, spansMonths, type ExportOptions } from '../lib/export/report';
import { formatMonthTitle } from '../lib/format';
import { notify } from '../lib/notify';
import { Alert, useErrorText } from './common';
import { DateField } from './DateField';
import { Icon } from './Icon';
import { BusyButton, Loading } from './Loading';

function Choice<T extends string>({ name, label, value, options, onChange }: { name: string; label: string; value: T; options: [NoInfer<T>, string][]; onChange(v: NoInfer<T>): void }) {
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="segmented">
        {options.map(([v, text]) => (
          <label key={v} className={`seg ${v === value ? 'active' : ''}`}>
            <input type="radio" name={name} value={v} checked={v === value} onChange={() => onChange(v)} />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Saves the ledger table of a month, or of any span up to a year, as an image, a workbook or a PDF. */
export function ExportDialog({ month, defaultType, onClose }: { month: string; defaultType: ExportOptions['type']; onClose(): void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { error } = useErrorText();
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const [format, setFormat] = useState<ExportFormat>('image');
  const [period, setPeriod] = useState<'month' | 'custom'>('month');
  const [custom, setCustom] = useState(() => monthBounds(month));
  const [type, setType] = useState(defaultType);
  const [content, setContent] = useState<'names' | 'amounts' | 'summary'>('names');
  const [totals, setTotals] = useState<ExportOptions['totals']>('monthly');
  const [loaded, setLoaded] = useState<{ key: string; entries: Entry[] } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  const { from, to } = period === 'month' ? monthBounds(month) : custom;
  const days = rangeDays(from, to);
  const rangeErr = days < 1 ? t('export.rangeOrder') : days > MAX_RANGE_DAYS ? t('export.rangeLong', { max: MAX_RANGE_DAYS }) : null;
  const key = `${from}/${to}`;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (rangeErr) return;
    let stale = false;
    setErr(null);
    api
      .entriesBetween(from, to)
      .then((r) => !stale && setLoaded({ key, entries: r.entries }))
      .catch((e) => !stale && setErr(e));
    return () => {
      stale = true;
    };
  }, [key, from, to, rangeErr, attempt]);

  // Entries of an earlier range never show (or get saved) under the new one.
  const entries = !rangeErr && loaded?.key === key ? loaded.entries : null;
  const report = useMemo(() => {
    if (!entries) return null;
    const count = entries.filter((e) => type === 'all' || e.type === type).length;
    return buildReport(
      entries,
      { from, to, type, withNames: content === 'names', summaryOnly: content === 'summary', totals },
      {
        title: type === 'all' ? t('export.reportTitle') : t(`dashboard.${type}`),
        date: t('export.date'),
        name: t('export.name'),
        income: t('dashboard.income'),
        expense: t('dashboard.expense'),
        balance: t('dashboard.balance'),
        total: t('export.total'),
        month: t('date.month'),
        period: t('export.period'),
        monthly: t('export.monthlyTitle'),
        baht: t('export.baht'),
        app: t('app.title'),
        count: t('dashboard.count', { count }),
      },
      locale,
    );
  }, [entries, from, to, type, content, totals, locale, t]);
  const hasRows = !!report?.rows.length;
  const layout = useMemo(() => (report?.rows.length ? layoutReport(report, format === 'pdf' ? 'a4' : 'image') : null), [report, format]);

  useEffect(() => {
    if (layout && preview.current) layout.draw(0, 1.5, preview.current);
  }, [layout]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!report || !hasRows) return;
    setBusy(true);
    try {
      const files = await makeFiles(report, format);
      await download(files);
      notify.success(t('export.done', { name: files.map((f) => f.name).join(', ') }));
      dialog.current?.close();
    } catch {
      notify.error(t('export.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="modal sheet export-dialog" onClose={onClose} aria-labelledby="export-title">
      <div className="sheet-handle" aria-hidden="true" />
      <div className="modal-head">
        <h2 id="export-title">{t('export.title')}</h2>
        <button type="button" className="btn icon-btn" aria-label={t('common.close')} onClick={() => dialog.current?.close()}>
          <Icon name="close" />
        </button>
      </div>
      <form onSubmit={submit}>
        <Choice
          name="export-format"
          label={t('export.format')}
          value={format}
          onChange={setFormat}
          options={[
            ['image', t('export.image')],
            ['xlsx', t('export.xlsx')],
            ['pdf', t('export.pdf')],
          ]}
        />
        <Choice
          name="export-period"
          label={t('export.period')}
          value={period}
          onChange={setPeriod}
          options={[
            ['month', formatMonthTitle(month, locale)],
            ['custom', t('export.custom')],
          ]}
        />
        {period === 'custom' && (
          <>
            <DateField id="export-from" label={t('export.from')} value={custom.from} onChange={(v) => setCustom({ ...custom, from: v })} />
            <DateField id="export-to" label={t('export.to')} value={custom.to} onChange={(v) => setCustom({ ...custom, to: v })} />
          </>
        )}
        <Choice
          name="export-type"
          label={t('dashboard.filter')}
          value={type}
          onChange={setType}
          options={[
            ['all', t('dashboard.all')],
            ['income', t('dashboard.income')],
            ['expense', t('dashboard.expense')],
          ]}
        />
        <Choice
          name="export-content"
          label={t('export.content')}
          value={content}
          onChange={setContent}
          options={[
            ['names', t('export.withNames')],
            ['amounts', t('export.amountsOnly')],
            ['summary', t('export.summaryOnly')],
          ]}
        />

        {/* Within one month the two are the same, so there is nothing to choose. */}
        {!rangeErr && spansMonths(from, to) && (
          <Choice
            name="export-totals"
            label={t('export.totals')}
            value={totals}
            onChange={setTotals}
            options={[
              ['monthly', t('export.totalsMonthly')],
              ['all', t('export.totalsAll')],
            ]}
          />
        )}

        {rangeErr ? (
          <Alert>{rangeErr}</Alert>
        ) : err ? (
          <Alert>
            {error(err)}{' '}
            <button type="button" className="btn btn-link" onClick={() => setAttempt(attempt + 1)}>
              {t('common.retry')}
            </button>
          </Alert>
        ) : (
          <div className="export-preview" role="group" aria-label={t('export.preview')} tabIndex={0}>
            {!report ? <Loading /> : hasRows ? <canvas ref={preview} aria-hidden="true" /> : <p className="empty">{t('export.empty')}</p>}
          </div>
        )}
        <p className="muted small export-note" aria-live="polite">
          {hasRows && report.labels.count}
          {hasRows && format === 'image' && layout!.pageCount > 1 && ` · ${t('export.manyImages', { n: layout!.pageCount })}`}
        </p>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => dialog.current?.close()}>
            {t('common.cancel')}
          </button>
          <BusyButton className="btn btn-primary" pending={busy} disabled={!hasRows}>
            {busy ? t('export.working') : t('export.submit')}
          </BusyButton>
        </div>
      </form>
    </dialog>
  );
}
