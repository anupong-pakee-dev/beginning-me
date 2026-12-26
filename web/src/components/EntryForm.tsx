import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, noteUrl, type Entry, type EntryType } from '../lib/api';
import { useAuth } from '../auth';
import { addDays, amountToInput, parseAmount, todayIso } from '../lib/format';
import { Alert, Field, useErrorText } from './common';
import { DateField } from './DateField';
import { notify } from '../lib/notify';
import { Icon } from './Icon';
import { BusyButton } from './Loading';

interface Props {
  entry?: Entry;
  defaultDate: string;
  defaultType?: EntryType;
  onSaved(e: Entry): void;
}

/** Type, name, amount, date. Shared by the modal / bottom sheet and the desktop quick-add panel. */
function EntryFields({
  entry,
  defaultDate,
  defaultType = 'expense',
  onSaved,
  onCancel,
  idPrefix,
  resetAfterSave,
}: Props & { onCancel?(): void; idPrefix: string; resetAfterSave?: boolean }) {
  const { t } = useTranslation();
  const { error, field } = useErrorText();
  const [type, setType] = useState<EntryType>(entry?.type ?? defaultType);
  const [name, setName] = useState(entry?.name ?? '');
  const [amount, setAmount] = useState(entry ? amountToInput(entry.amount) : '');
  const [date, setDate] = useState(entry?.occurredOn ?? defaultDate);
  const [err, setErr] = useState<unknown>(null);
  const [amountErr, setAmountErr] = useState<string>();
  const [pending, setPending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  // With note_me sign-in, an entry can get a note there for its details (receipt, warranty, why…).
  const { sso } = useAuth();
  const [withNote, setWithNote] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const canAttach = !!sso && !entry?.noteId;

  // Follow the month being browsed until the user picks a date themselves.
  useEffect(() => {
    if (!entry) setDate(defaultDate);
  }, [defaultDate, entry]);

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
      const body = { type, name: name.trim(), amount: satang, occurred_on: date, ...(canAttach && withNote ? { note: { body: noteBody } } : {}) };
      const res = entry ? await api.updateEntry(entry.id, body) : await api.createEntry(body);
      notify.success(t(entry ? 'notice.entryUpdated' : 'notice.entryAdded', { name: res.entry.name }), {
        ...(res.entry.noteId && !entry?.noteId ? { title: t('notice.withNote') } : {}),
      });
      if (resetAfterSave) {
        setName('');
        setAmount('');
        setWithNote(false);
        setNoteBody('');
        nameRef.current?.focus();
      }
      onSaved(res.entry);
    } catch (x) {
      setErr(x);
    } finally {
      setPending(false);
    }
  }

  const hasFieldErr = err instanceof ApiError && Object.keys(err.fields).length > 0;
  const today = todayIso();
  const yesterday = addDays(today, -1);

  return (
    <form onSubmit={submit} noValidate>
      {!!err && !hasFieldErr && <Alert>{error(err)}</Alert>}

      <fieldset className="field">
        <legend>{t('entry.type')}</legend>
        <div className="type-toggle" role="radiogroup">
          {(['income', 'expense'] as const).map((tp) => (
            <label key={tp} className={`seg seg-${tp} ${type === tp ? 'active' : ''}`}>
              <input type="radio" name={`${idPrefix}-type`} value={tp} checked={type === tp} onChange={() => setType(tp)} />
              {tp === 'income' ? t('dashboard.income') : t('dashboard.expense')}
            </label>
          ))}
        </div>
      </fieldset>

      <Field id={`${idPrefix}-amount`} label={t('entry.amount')} name="amount" className="amount-input" required inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} onCalc={setAmount} error={amountErr ?? field(err, 'amount')} />
      <Field id={`${idPrefix}-name`} ref={nameRef} label={t('entry.name')} name="name" required maxLength={100} autoComplete="off" placeholder={t('entry.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} error={field(err, 'name')} />

      <div className="date-chips" role="group" aria-label={t('entry.quickDate')}>
        <button type="button" className={`chip ${date === today ? 'active' : ''}`} aria-pressed={date === today} onClick={() => setDate(today)}>
          {t('entry.today')}
        </button>
        <button type="button" className={`chip ${date === yesterday ? 'active' : ''}`} aria-pressed={date === yesterday} onClick={() => setDate(yesterday)}>
          {t('entry.yesterday')}
        </button>
      </div>
      <DateField id={`${idPrefix}-date`} value={date} onChange={setDate} />
      {field(err, 'occurred_on') && <small className="field-error">{field(err, 'occurred_on')}</small>}

      {canAttach && (
        <div className="note-attach">
          <label className="check-row">
            <input type="checkbox" checked={withNote} onChange={(e) => setWithNote(e.target.checked)} />
            <Icon name="notes" size={18} />
            {t('entry.attachNote')}
          </label>
          {withNote && (
            <div className="field">
              <label htmlFor={`${idPrefix}-note`}>{t('entry.noteBody')}</label>
              <textarea
                id={`${idPrefix}-note`}
                rows={3}
                maxLength={10000}
                placeholder={t('entry.noteBodyPlaceholder')}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
              />
              <small className="hint">{t('entry.noteHint')}</small>
            </div>
          )}
        </div>
      )}
      {sso && entry?.noteId && (
        <a className="btn btn-ghost note-open" href={noteUrl(sso.appUrl, entry.noteId)}>
          <Icon name="notes" size={18} />
          {t('entry.openNote')}
        </a>
      )}

      <div className="modal-actions" style={onCancel ? undefined : { gridTemplateColumns: '1fr' }}>
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        )}
        <BusyButton className="btn btn-primary" pending={pending}>
          {pending ? t('common.saving') : t('common.save')}
        </BusyButton>
      </div>
    </form>
  );
}

/** Add/edit in a modal dialog; on phones the CSS turns it into a bottom sheet. */
export function EntryForm({ onClose, ...props }: Props & { onClose(): void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="modal sheet" onClose={onClose} aria-labelledby="entry-form-title">
      <div className="sheet-handle" aria-hidden="true" />
      <div className="modal-head">
        <h2 id="entry-form-title">{props.entry ? t('entry.editTitle') : t('entry.addTitle')}</h2>
        <button type="button" className="btn icon-btn" aria-label={t('common.close')} onClick={() => dialog.current?.close()}>
          <Icon name="close" />
        </button>
      </div>
      <EntryFields {...props} idPrefix="dlg" onCancel={() => dialog.current?.close()} />
    </dialog>
  );
}

/** Always-open panel beside the lists on wide screens; clears itself for the next entry. */
export function QuickAdd(props: Props) {
  const { t } = useTranslation();
  return (
    <section className="card quick-add" aria-labelledby="quick-add-title">
      <h2 id="quick-add-title">{t('entry.quickAdd')}</h2>
      <EntryFields {...props} idPrefix="qa" resetAfterSave />
      <p className="muted small" style={{ margin: '0.75rem 0 0' }}>
        {t('entry.quickAddHint')}
      </p>
    </section>
  );
}
