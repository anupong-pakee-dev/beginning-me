import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../i18n';
import { evaluate, formatResult, resultToInput, toOp, unusableReason, type Op } from '../lib/calc';
import { numberLocale, parseAmount } from '../lib/format';

const OP_LABEL: Record<Op, string> = { '+': '+', '-': '−', '×': '×', '÷': '÷' };

/** Shown under an amount input: work out a figure, then put it in the field. */
export function Calculator({ id, initial, onUse, onClose }: { id: string; initial: string; onUse(text: string): void; onClose(): void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  // Start from what's already in the field, so "500" can become "500+250".
  const [expr, setExpr] = useState(() => (parseAmount(initial) !== null ? initial.normalize('NFKC').replace(/[,\s฿]/g, '') : ''));
  const panel = useRef<HTMLDivElement>(null);
  const result = evaluate(expr);
  const usable = result !== null && parseAmount(resultToInput(result)) !== null;
  const reason = usable ? null : unusableReason(expr);
  const nf = new Intl.NumberFormat(numberLocale[locale], { maximumFractionDigits: 2 });

  useEffect(() => {
    panel.current?.focus();
  }, []);

  const lastIsOp = (s: string) => !!toOp(s.slice(-1));

  function press(key: string) {
    setExpr((s) => {
      if (key === 'C') return '';
      if (key === '⌫') return s.slice(0, -1);
      if (key === '=') return result !== null ? resultToInput(result) : s;
      const op = toOp(key);
      if (op) {
        if (!s) return op === '-' ? '-' : s;
        if (s === '-') return s;
        return lastIsOp(s) ? s.slice(0, -1) + op : s + op;
      }
      if (key === '.') {
        const tail = s.split(/[+\-×÷]/).pop() ?? '';
        if (tail.includes('.')) return s;
        return s + (tail === '' ? '0.' : '.');
      }
      if (/^\d$/.test(key)) {
        const tail = s.split(/[+\-×÷]/).pop() ?? '';
        if (/\.\d\d$/.test(tail)) return s; // max 2 decimals
        if (tail === '0') return s.slice(0, -1) + key;
        return s + key;
      }
      return s;
    });
  }

  function use() {
    if (!usable || result === null) return;
    onUse(resultToInput(result));
  }

  function onKeyDown(e: KeyboardEvent) {
    const k = e.key;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^\d$/.test(k) || k === '.' || toOp(k)) press(k);
    else if (k === 'Backspace') press('⌫');
    else if (k === 'Delete') press('C');
    else if (k === '=') press('=');
    else if (k === 'Enter') {
      // Enter in a form would submit it; here it puts the result in the field.
      if ((e.target as HTMLElement).tagName === 'BUTTON' && e.target !== panel.current) return;
      use();
    } else if (k === 'Escape') onClose();
    else return;
    e.preventDefault();
    e.stopPropagation(); // keep Escape from closing the dialog around us
  }

  const display = expr.replace(/-/g, '−').replace(/(\d+)(\.\d*)?/g, (_, int: string, dec = '') => nf.format(Number(int)) + dec);

  const keys: { k: string; label?: string; cls?: string; aria?: string }[] = [
    { k: 'C', cls: 'calc-fn', aria: t('calc.clear') },
    { k: '⌫', cls: 'calc-fn', aria: t('calc.backspace') },
    { k: '÷', cls: 'calc-op', aria: t('calc.divide') },
    { k: '×', cls: 'calc-op', aria: t('calc.multiply') },
    { k: '7' }, { k: '8' }, { k: '9' },
    { k: '-', label: OP_LABEL['-'], cls: 'calc-op', aria: t('calc.minus') },
    { k: '4' }, { k: '5' }, { k: '6' },
    { k: '+', cls: 'calc-op', aria: t('calc.plus') },
    { k: '1' }, { k: '2' }, { k: '3' },
    { k: '=', cls: 'calc-eq', aria: t('calc.equals') },
    { k: '0', cls: 'calc-zero' }, { k: '.', aria: t('calc.decimal') },
  ];

  return (
    <div ref={panel} id={id} className="calc" role="group" aria-label={t('calc.title')} tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="calc-screen" aria-live="polite">
        <div className="calc-expr">{display || '0'}</div>
        <div className="calc-result">{result !== null && expr !== resultToInput(result) ? `= ${formatResult(result, locale)}` : ' '}</div>
        {reason && <div className="calc-hint">{t(`calc.reason.${reason}`)}</div>}
      </div>
      <div className="calc-keys">
        {keys.map(({ k, label, cls, aria }) => (
          <button key={k} type="button" className={`calc-key ${cls ?? ''}`} aria-label={aria} onClick={() => press(k)}>
            {label ?? k}
          </button>
        ))}
      </div>
      <div className="calc-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          {t('common.close')}
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!usable} onClick={use}>
          {t('calc.use')}
        </button>
      </div>
    </div>
  );
}
