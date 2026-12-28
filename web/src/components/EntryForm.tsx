import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, noteUrl, type Entry, type EntryType } from '../lib/api';
import { useGoneNotes } from '../lib/liveNotes';
import { useAuth } from '../auth';
import { useLocale } from '../i18n';
import { addDays, amountToInput, formatDay, formatMoneyShort, todayIso } from '../lib/format';
import { amountOf, pressPad, type Frequent, type PadKey } from '../lib/quick';
import { Alert, Field, useErrorText } from './common';
import { DateField } from './DateField';
import { Icon } from './Icon';
import { BusyButton } from './Loading';

interface Props {
  entry?: Entry;
  defaultDate: string;
  /** Names noted often, offered as one-tap chips on a new entry. */
  frequent?: Frequent[];
  /** The chip that opened the form. */
  preset?: Frequent;
  /** `withNote`: a note in note_me was made along with it. */
  onSaved(e: Entry, withNote: boolean): void;
}

const PHONE = '(max-width: 899px)';
/** The one-column layout with the tab bar. */
export function usePhone() {
  return useSyncExternalStore(
    (fn) => {
      const m = window.matchMedia(PHONE);
      m.addEventListener('change', fn);
      return () => m.removeEventListener('change', fn);
    },
    () => window.matchMedia(PHONE).matches,
  );
}

/** One-tap chips with the names noted most often and their latest amounts. */
export function FrequentChips({ items, chosen, onPick }: { items: Frequent[]; chosen?: string; onPick(f: Frequent): void }) {
  const locale = useLocale();
  return (
    <div className="freq-chips">
      {items.map((f) => (
        <button key={`${f.type}:${f.name}`} type="button" className={`chip ${chosen === f.name ? 'active' : ''}`} aria-pressed={chosen === undefined ? undefined : chosen === f.name} onClick={() => onPick(f)}>
          <span className="chip-name">{f.name}</span>
          <span className="chip-amount">{formatMoneyShort(f.amount, locale)}</span>
        </button>
      ))}
    </div>
  );
}

const PAD: PadKey[] = ['1', '2', '3', 'del', '4', '5', '6', '+', '7', '8', '9', '-', '.', '0', '00', '='];
const PAD_ARIA: Partial<Record<PadKey, string>> = { del: 'calc.backspace', '+': 'calc.plus', '-': 'calc.minus', '=': 'calc.equals', '.': 'calc.decimal' };

/** Phones: big number keys under the form, in place of the system keyboard. */
function Keypad({ onPress }: { onPress(k: PadKey): void }) {
  const { t } = useTranslation();
  return (
    <div className="keypad" role="group" aria-label={t('entry.keypad')}>
      {PAD.map((k) => (
        <button key={k} type="button" className={/[\d.]/.test(k) ? undefined : 'keypad-fn'} aria-label={PAD_ARIA[k] && t(PAD_ARIA[k])} onClick={() => onPress(k)}>
          {k === 'del' ? <Icon name="backspace" size={24} /> : k === '-' ? '−' : k}
        </button>
      ))}
    </div>
  );
}

/** 6500 → '65', 6550 → '65.50': figures from past entries read best without empty decimals. */
const amountToField = (satang: number) => amountToInput(satang).replace(/\.00$/, '');

/** Type, amount, name, date. Shared by the modal / bottom sheet and the desktop quick-add panel. */
function EntryFields({
  entry,
  defaultDate,
  frequent = [],
  preset,
  onSaved,
  idPrefix,
  resetAfterSave,
}: Props & { idPrefix: string; resetAfterSave?: boolean }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const onPhoneSheet = usePhone() && !resetAfterSave;
  const { error, field } = useErrorText();
  const [type, setType] = useState<EntryType>(entry?.type ?? preset?.type ?? 'expense');
  const [name, setName] = useState(entry?.name ?? preset?.name ?? '');
  const [amount, setAmount] = useState(() => (entry ? amountToField(entry.amount) : preset ? amountToField(preset.amount) : ''));
  // The amount came from a chip (or the entry being edited): the first number key replaces it.
  const prefilled = useRef(!!(entry || preset));
  const [date, setDate] = useState(entry?.occurredOn ?? defaultDate);
  const [err, setErr] = useState<unknown>(null);
  const [amountErr, setAmountErr] = useState<string>();
  const [nameErr, setNameErr] = useState<string>();
  // The number keys stand in for the keyboard while the amount is being filled in.
  const [pad, setPad] = useState(true);
  const [pending, setPending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  // With note_me sign-in, an entry can get a note there for its details (receipt, warranty, why…).
  const { sso } = useAuth();
  const [withNote, setWithNote] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const gone = useGoneNotes();
  /** The note to open; one deleted in note_me leaves room for a new one. */
  const noteId = entry?.noteId && !gone.has(entry.noteId) ? entry.noteId : null;
  const canAttach = !!sso && !noteId;

  // Follow the month being browsed until the user picks a date themselves.
  useEffect(() => {
    if (!entry) setDate(defaultDate);
  }, [defaultDate, entry]);

  const satang = amountOf(amount);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setAmountErr(undefined);
    setNameErr(undefined);
    if (satang === null) {
      setAmountErr(t(amount.trim() ? 'field.FIELD_AMOUNT_FORMAT' : 'field.FIELD_REQUIRED'));
      amountRef.current?.focus();
      return;
    }
    if (!name.trim()) {
      setNameErr(t('field.FIELD_REQUIRED'));
      nameRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      const body = { type, name: name.trim(), amount: satang, occurred_on: date, ...(canAttach && withNote ? { note: { body: noteBody } } : {}) };
      const res = entry ? await api.updateEntry(entry.id, body) : await api.createEntry(body);
      if (resetAfterSave) {
        setName('');
        setAmount('');
        setWithNote(false);
        setNoteBody('');
        prefilled.current = false;
        amountRef.current?.focus();
      }
      onSaved(res.entry, !!res.entry.noteId && res.entry.noteId !== entry?.noteId);
    } catch (x) {
      setErr(x);
    } finally {
      setPending(false);
    }
  }

  const hasFieldErr = err instanceof ApiError && Object.keys(err.fields).length > 0;
  const today = todayIso();
  const yesterday = addDays(today, -1);
  const [otherDay, setOtherDay] = useState(false);
  const isOther = otherDay || (date !== today && date !== yesterday);
  const chips = entry ? [] : frequent.filter((f) => f.type === type);

  function setAmountTo(text: string) {
    setAmount(text);
    prefilled.current = false;
    setAmountErr(undefined);
  }

  function pick(f: Frequent) {
    setName(f.name);
    setNameErr(undefined);
    // An amount the person typed themselves stays.
    if (!amount || prefilled.current) {
      setAmountTo(amountToField(f.amount));
      prefilled.current = true;
    }
  }

  function press(k: PadKey) {
    const fresh = prefilled.current && /[\d.]/.test(k);
    prefilled.current = false;
    setAmount((now) => pressPad(fresh ? '' : now, k));
    setAmountErr(undefined);
  }

  const pickDay = (day: string) => {
    setDate(day);
    setOtherDay(false);
  };
  const sign = type === 'income' ? '+' : '−';
  const isSum = satang !== null && /\d\s*[+\-−×÷*/x]/i.test(amount);
  const saveLabel =
    satang === null ? t('entry.needAmount') : !name.trim() ? t('entry.needName') : entry ? t('entry.saveEdit') : t('entry.saveAmount', { amount: sign + formatMoneyShort(satang, locale) });

  return (
    <form className="entry-form" onSubmit={submit} noValidate>
      {!!err && !hasFieldErr && <Alert>{error(err)}</Alert>}

      <fieldset className="field entry-type">
        <legend>{t('entry.type')}</legend>
        <div className="type-toggle" role="radiogroup">
          {(['expense', 'income'] as const).map((tp) => (
            <label key={tp} className={`seg seg-${tp} ${type === tp ? 'active' : ''}`}>
              <input type="radio" name={`${idPrefix}-type`} value={tp} checked={type === tp} onChange={() => setType(tp)} />
              {tp === 'income' ? t('dashboard.income') : t('dashboard.expense')}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="entry-amount-field">
        <Field
          id={`${idPrefix}-amount`}
          ref={amountRef}
          label={t('entry.amount')}
          name="amount"
          className="amount-input"
          required
          inputMode={onPhoneSheet ? 'none' : 'decimal'}
          autoComplete="off"
          placeholder="0"
          value={amount}
          onFocus={() => setPad(true)}
          onChange={(e) => setAmountTo(e.target.value)}
          onCalc={setAmountTo}
          error={amountErr ?? field(err, 'amount')}
        />
        <span className="amount-sum" aria-live="polite">
          {isSum && `= ${formatMoneyShort(satang, locale)}`}
        </span>
      </div>
      <div className="entry-name-field">
        <Field
          id={`${idPrefix}-name`}
          ref={nameRef}
          label={t('entry.name')}
          name="name"
          required
          maxLength={100}
          autoComplete="off"
          placeholder={t('entry.namePlaceholder')}
          value={name}
          onFocus={() => setPad(false)}
          onChange={(e) => {
            setName(e.target.value);
            setNameErr(undefined);
          }}
          error={nameErr ?? field(err, 'name')}
        />
      </div>
      {chips.length > 0 && (
        <div className="entry-frequent" role="group" aria-label={t('entry.frequent')}>
          <span className="freq-label" aria-hidden="true">
            {t('entry.frequent')}
          </span>
          <FrequentChips items={chips} chosen={name} onPick={pick} />
        </div>
      )}

      <div className="date-chips" role="group" aria-label={t('entry.quickDate')}>
        <button type="button" className={`chip ${!isOther && date === today ? 'active' : ''}`} aria-pressed={!isOther && date === today} onClick={() => pickDay(today)}>
          {t('entry.today')}
        </button>
        <button type="button" className={`chip ${!isOther && date === yesterday ? 'active' : ''}`} aria-pressed={!isOther && date === yesterday} onClick={() => pickDay(yesterday)}>
          {t('entry.yesterday')}
        </button>
        <button type="button" className={`chip ${isOther ? 'active' : ''}`} aria-pressed={isOther} aria-expanded={otherDay} onClick={() => setOtherDay(!otherDay)}>
          {isOther ? formatDay(date, locale) : t('entry.otherDate')}
        </button>
      </div>
      {otherDay && <DateField id={`${idPrefix}-date`} value={date} onChange={setDate} />}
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
                onFocus={() => setPad(false)}
                onChange={(e) => setNoteBody(e.target.value)}
              />
              <small className="hint">{t('entry.noteHint')}</small>
            </div>
          )}
        </div>
      )}
      {sso && noteId && (
        <a className="btn btn-ghost note-open" href={noteUrl(sso.appUrl, noteId)}>
          <Icon name="notes" size={18} />
          {t('entry.openNote')}
        </a>
      )}

      {onPhoneSheet && pad && <Keypad onPress={press} />}

      <div className="entry-save">
        <BusyButton className={`btn btn-primary ${satang === null || !name.trim() ? 'btn-wait' : ''}`} pending={pending}>
          {pending ? t('common.saving') : saveLabel}
        </BusyButton>
      </div>
    </form>
  );
}

/** Add/edit in a modal dialog; on phones the CSS turns it into a bottom sheet. */
export function EntryForm({ onClose, onDelete, ...props }: Props & { onClose(): void; onDelete?(e: Entry): void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLInputElement>('.amount-input')?.focus();
  }, []);

  return (
    <dialog ref={dialog} className="modal sheet entry-sheet" onClose={onClose} aria-labelledby="entry-form-title">
      <div className="sheet-handle" aria-hidden="true" />
      <div className="modal-head">
        <h2 id="entry-form-title">{props.entry ? t('entry.editTitle') : t('entry.addTitle')}</h2>
        {props.entry && onDelete && (
          <button type="button" className="btn btn-sm modal-delete" onClick={() => onDelete(props.entry!)}>
            <Icon name="trash" size={18} />
            {t('dashboard.delete')}
          </button>
        )}
        <button type="button" className="btn icon-btn" aria-label={t('common.close')} onClick={() => dialog.current?.close()}>
          <Icon name="close" />
        </button>
      </div>
      <EntryFields {...props} idPrefix="dlg" />
    </dialog>
  );
}

/** Always-open panel above the list on wide screens; clears itself for the next entry. */
export function QuickAdd(props: Props) {
  const { t } = useTranslation();
  return (
    <section className="card quick-add" aria-labelledby="quick-add-title">
      <h2 id="quick-add-title">{t('entry.quickAdd')}</h2>
      <EntryFields {...props} idPrefix="qa" resetAfterSave />
      <p className="muted small quick-hint">
        {t('entry.quickAddHint')}
      </p>
    </section>
  );
}
