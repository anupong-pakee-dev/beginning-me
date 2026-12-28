import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth';
import { useLocale } from '../i18n';
import { noteUrl, type Entry } from '../lib/api';
import { formatMoney } from '../lib/format';
import { useGoneNotes } from '../lib/liveNotes';
import { Icon } from './Icon';
import { useDragSort } from './useDragSort';

/**
 * One day's entries. A tap on a row opens it to edit or delete; its handle arranges or deletes it.
 */
export function EntryRows({
  entries,
  focusId,
  onEdit,
  onArrange,
  onBin,
}: {
  entries: Entry[];
  focusId?: string | null;
  onEdit(e: Entry): void;
  /** Ids of this list in their new order. */
  onArrange(ids: string[]): void;
  onBin(e: Entry): void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { sso } = useAuth();
  const gone = useGoneNotes();
  const sort = useDragSort({ items: entries, nameOf: (e) => e.name, onArrange, onBin });

  const summary = (e: Entry) => (
    <>
      <span className="entry-icon" aria-hidden="true">
        {e.type === 'income' ? '+' : '−'}
      </span>
      <span className="entry-main">
        {/* React escapes text, so user-entered names can't inject HTML. */}
        <span className="entry-name">{e.name}</span>
      </span>
      <span className={`entry-amount amount-${e.type}`}>
        {e.type === 'income' ? '+' : '−'}
        {formatMoney(e.amount, locale)}
      </span>
    </>
  );

  return (
    <>
      <ul ref={sort.list} className={`entries${sort.listClass}`}>
        {entries.map((e, i) => (
          <li
            key={e.id}
            data-entry={e.id}
            className={`entry has-grip entry-${e.type}${e.id === focusId ? ' entry-focus' : ''}${sort.itemClass(i)}`}
            {...sort.item(i)}
          >
            {sort.grip(e, i)}
            <button type="button" className="entry-open" onClick={() => onEdit(e)}>
              {summary(e)}
              <span className="sr-only">{t('dashboard.edit')}</span>
            </button>
            {sso && e.noteId && !gone.has(e.noteId) && (
              <a className="btn icon-btn-sm entry-note" href={noteUrl(sso.appUrl, e.noteId)} aria-label={t('dashboard.noteLabel', { name: e.name })} title={t('dashboard.noteLabel', { name: e.name })}>
                <Icon name="notes" size={18} />
              </a>
            )}
          </li>
        ))}
      </ul>
      {sort.overlay((e) => ({ className: `entry-${e.type}`, content: summary(e) }))}
    </>
  );
}
