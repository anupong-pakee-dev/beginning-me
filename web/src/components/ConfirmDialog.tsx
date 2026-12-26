import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { answerConfirm, useConfirmRequest, type ConfirmRequest } from '../lib/confirm';
import { Blossom } from './Blossom';

/** Shows whatever askConfirm() is asking, once for the whole app. */
export function ConfirmHost() {
  const req = useConfirmRequest();
  const { pathname } = useLocation();
  useEffect(() => () => answerConfirm(false), [pathname]); // leaving the page means no
  return req && <ConfirmDialog key={req.id} req={req} />;
}

function ConfirmDialog({ req }: { req: ConfirmRequest }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  const danger = req.tone !== 'info';

  // A layout effect, so close() runs while the dialog is still in the page and can hand
  // focus back to the button that asked.
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    (danger ? cancelRef : okRef).current?.focus();
    return () => d.close();
  }, [danger]);

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      className={`modal confirm st-${danger ? 'error' : 'info'}`}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
      onCancel={(e) => {
        e.preventDefault();
        answerConfirm(false);
      }}
      onMouseDown={(e) => e.target === e.currentTarget && answerConfirm(false)}
    >
      <div className="confirm-body">
        <Blossom kind={danger ? 'warning' : 'info'} size={76} className="confirm-blossom" />
        <h2 id="confirm-title">{req.title}</h2>
        <p id="confirm-message">{req.message}</p>
        <div className="confirm-actions">
          <button ref={cancelRef} type="button" className="btn btn-ghost" onClick={() => answerConfirm(false)}>
            {t('common.cancel')}
          </button>
          <button ref={okRef} type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => answerConfirm(true)}>
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
