import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Entry, type EntryType } from '../lib/api';
import { amountToInput, parseAmount } from '../lib/format';
import { Alert, Field, useErrorText } from './common';
import { DateField } from './DateField';

/** Short add/edit form in a modal dialog: type, name, amount, date. */
export function EntryForm({
  entry,
  defaultDate,
  defaultType = 'expense',
  onClose,
  onSaved,
}: {
  entry?: Entry;
  defaultDate: string;
  defaultType?: EntryType;
  onClose(): void;
  onSaved(e: Entry): void;
}) {
  const { t } = useTranslation();
  const { error, field } = useErrorText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [type, setType] = useState<EntryType>(entry?.type ?? defaultType);
  const [name, setName] = useState(entry?.name ?? '');
  const [amount, setAmount] = useState(entry ? amountToInput(entry.amount) : '');
  const [date, setDate] = useState(entry?.occurredOn ?? defaultDate);
  const [err, setErr] = useState<unknown>(null);
  const [amountErr, setAmountErr] = useState<string>();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setAmountErr(undefined);
    const satang = parseAmount(amount);
    if (satang === null) {
      setAmountErr(t(amount.trim() ? 'field.FIELD_AMOUNT_FORMAT' : 'field.FIELD_REQUIRED'));
      return;
    }
    setPending(true);
    try {
      const body = { type, name: name.trim(), amount: satang, occurred_on: date };
      const res = entry ? await api.updateEntry(entry.id, body) : await api.createEntry(body);
      onSaved(res.entry);
    } catch (x) {
      setErr(x);
    } finally {
      setPending(false);
    }
  }

  const hasFieldErr = err instanceof ApiError && Object.keys(err.fields).length > 0;

  return (
    <dialog ref={dialog} className="modal" onClose={onClose} aria-labelledby="entry-form-title">
      <form onSubmit={submit} noValidate>
        <h2 id="entry-form-title">{entry ? t('entry.editTitle') : t('entry.addTitle')}</h2>
        {!!err && !hasFieldErr && <Alert>{error(err)}</Alert>}

        <fieldset className="field">
          <legend>{t('entry.type')}</legend>
          <div className="segmented" role="radiogroup">
            {(['income', 'expense'] as const).map((tp) => (
              <label key={tp} className={`seg seg-${tp} ${type === tp ? 'active' : ''}`}>
                <input type="radio" name="type" value={tp} checked={type === tp} onChange={() => setType(tp)} />
                {tp === 'income' ? t('dashboard.income') : t('dashboard.expense')}
              </label>
            ))}
          </div>
        </fieldset>

        <Field label={t('entry.name')} name="name" required maxLength={100} autoComplete="off" placeholder={t('entry.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} error={field(err, 'name')} />
        <Field label={t('entry.amount')} name="amount" required inputMode="decimal" autoComplete="off" placeholder={t('entry.amountPlaceholder')} value={amount} onChange={(e) => setAmount(e.target.value)} error={amountErr ?? field(err, 'amount')} />
        <DateField id="occurred_on" value={date} onChange={setDate} />
        {field(err, 'occurred_on') && <small className="field-error">{field(err, 'occurred_on')}</small>}

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => dialog.current?.close()}>
            {t('common.cancel')}
          </button>
          <button className="btn btn-primary" disabled={pending}>
            {pending ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
