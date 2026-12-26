import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { dropIndex, move, nearestIndex, placeWhile, withinGroup } from '../lib/reorder';
import { Icon } from './Icon';

/** Pixels the pointer must travel before a press on the handle becomes a drag. */
const THRESHOLD = 4;
/** Within this distance of the top edge or the bin, the list scrolls. */
const EDGE = 70;

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface Drag<T> {
  item: T;
  from: number;
  /** Place it would take if dropped now. */
  to: number;
  overBin: boolean;
  /** Where the floating copy is drawn (viewport). */
  ghost: CSSProperties;
  /** Every item's box when the drag began. */
  boxes: Box[];
}

interface Options<T> {
  items: T[];
  nameOf(item: T): string;
  /** Ids of the list in their new order. */
  onArrange(ids: string[]): void;
  onBin(item: T): void;
  /** Items only trade places with neighbours of the same group. */
  groupOf?(item: T): string;
  /** Cards side by side instead of rows. */
  grid?: boolean;
  /** The list scrolls by itself inside a dialog, instead of with the page. */
  inDialog?: boolean;
}

/**
 * Lets a list be arranged by its handles: drag one up or down, or to the bin along the bottom of
 * the screen to delete. With the keyboard: arrows and Delete. Used by entries, goals and deposits,
 * so all of them behave the same.
 *
 * Put `list` on the <ul>, `item(i)` on each <li>, `grip(item, i)` in it, and `overlay(…)` after the list.
 */
export function useDragSort<T extends { id: string }>(o: Options<T>) {
  const { t } = useTranslation();
  const { items } = o;
  const list = useRef<HTMLUListElement>(null);
  const bin = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag<T> | null>(null);
  const [said, setSaid] = useState('');
  const stop = useRef<(() => void) | null>(null);
  const refocus = useRef<string | null>(null);
  // The drag outlives renders, so it must reach the current callbacks.
  const now = useRef(o);
  now.current = o;

  useEffect(() => () => stop.current?.(), []);

  // Moving an item in the page can drop its focus; give it back so the arrows keep working.
  useEffect(() => {
    if (!refocus.current) return;
    const i = items.findIndex((x) => x.id === refocus.current);
    list.current?.children[i]?.querySelector<HTMLElement>('.entry-grip')?.focus();
    refocus.current = null;
  }, [items]);

  const clamp = (from: number, to: number) => (o.groupOf ? withinGroup(items.map(o.groupOf), from, to) : to);

  function begin(ev: ReactPointerEvent<HTMLButtonElement>, from: number) {
    const ul = list.current;
    if (ev.button !== 0 || stop.current || !ul) return;
    const { pointerId, clientX: x0, clientY: y0 } = ev;
    const ids = items.map((x) => x.id);
    const scrolled = () => (o.inDialog ? ul.scrollTop : window.scrollY);
    // Measured as if nothing were scrolled, so they hold while the list scrolls.
    const boxes: Box[] = [...ul.children].map((li) => {
      const r = li.getBoundingClientRect();
      return { top: r.top + scrolled(), bottom: r.bottom + scrolled(), left: r.left, right: r.right };
    });
    const centres = boxes.map((b) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 }));
    const start = scrolled();
    const own = boxes[from];
    // Cards float as a small row under the pointer; rows keep their size.
    const width = o.grid ? Math.min(300, own.right - own.left) : own.right - own.left;
    const height = o.grid ? 60 : own.bottom - own.top;
    const grab = o.grid ? 30 : y0 + start - own.top;
    let [x, y] = [x0, y0];
    let last: Drag<T> | null = null;
    // A handle can already lie where the bin appears: then it counts only after leaving that strip.
    let armed = false;
    let frame = 0;

    const update = () => {
      const binTop = bin.current?.getBoundingClientRect().top;
      if (binTop !== undefined && (y0 < binTop || y < binTop)) armed = true;
      const overBin = armed && binTop !== undefined && y >= binTop;
      const to = o.grid
        ? nearestIndex(centres, { x: centres[from].x + x - x0, y: centres[from].y + y - y0 + scrolled() - start })
        : dropIndex(centres.map((c) => c.y), from, y + scrolled());
      last = {
        item: items[from],
        from,
        to: clamp(from, to),
        overBin,
        ghost: {
          // Over the bin it rests on the edge, so it doesn't hide what the bin says.
          top: overBin ? Math.min(y - grab, binTop + 8 - height) : y - grab,
          left: o.grid ? Math.max(8, Math.min(x - 24, window.innerWidth - width - 8)) : own.left + (x - x0) * 0.15,
          width,
        },
        boxes,
      };
      setDrag(last);
    };
    const tick = () => {
      const binTop = bin.current?.getBoundingClientRect().top ?? window.innerHeight;
      const view = o.inDialog ? ul.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const low = Math.min(view.bottom, binTop);
      const before = scrolled();
      const by = y < view.top + EDGE ? y - view.top - EDGE : y > low - EDGE && y < binTop ? y - (low - EDGE) : 0;
      if (by) (o.inDialog ? ul : window).scrollBy({ top: Math.max(-EDGE, Math.min(EDGE, by)) / 6, behavior: 'instant' });
      // The bin only exists from the second frame on; a quick flick may already be over it.
      if (scrolled() !== before || last?.overBin !== (armed && y >= binTop)) update();
      frame = requestAnimationFrame(tick);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      [x, y] = [e.clientX, e.clientY];
      if (!last) {
        if (Math.hypot(x - x0, y - y0) < THRESHOLD) return;
        document.documentElement.classList.add('dragging-entry');
        frame = requestAnimationFrame(tick);
      }
      update();
    };
    const end = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      document.documentElement.classList.remove('dragging-entry');
      stop.current = null;
      setDrag(null);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (last) {
        [x, y] = [e.clientX, e.clientY];
        update();
      }
      const drop = last;
      end();
      if (drop?.overBin) now.current.onBin(drop.item);
      else if (drop && drop.to !== from) now.current.onArrange(move(ids, from, drop.to));
    };
    const onCancel = (e: PointerEvent) => e.pointerId === pointerId && end();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // or it would also close the dialog around the list
      e.stopPropagation();
      end();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    stop.current = end;
  }

  function onKeyDown(ev: KeyboardEvent, x: T, i: number) {
    const back = ev.key === 'ArrowUp' || (o.grid && ev.key === 'ArrowLeft');
    const on = ev.key === 'ArrowDown' || (o.grid && ev.key === 'ArrowRight');
    if (ev.key === 'Delete') {
      ev.preventDefault();
      o.onBin(x);
    } else if (back || on) {
      ev.preventDefault();
      const to = clamp(i, Math.max(0, Math.min(items.length - 1, back ? i - 1 : i + 1)));
      if (to === i) return;
      refocus.current = x.id;
      o.onArrange(move(items.map((y) => y.id), i, to));
      setSaid(t('arrange.moved', { name: o.nameOf(x), n: to + 1, total: items.length }));
    }
  }

  /** How far item i sits from its own place while the drag is on. */
  function shift(i: number): string {
    if (!drag || drag.overBin) return 'none';
    const { from, to, boxes } = drag;
    if (o.grid) {
      const place = boxes[placeWhile(i, from, to)];
      return `translate(${place.left - boxes[i].left}px, ${place.top - boxes[i].top}px)`;
    }
    const h = boxes[from].bottom - boxes[from].top;
    const by = i === from ? (to > from ? boxes[to].bottom - boxes[from].bottom : boxes[to].top - boxes[from].top) : (placeWhile(i, from, to) - i) * h;
    return `translateY(${by}px)`;
  }

  return {
    list,
    listClass: drag ? ' arranging' : '',
    item: (i: number): { style?: CSSProperties } => (drag ? { style: { transform: shift(i) } } : {}),
    itemClass: (i: number) => (drag?.from === i ? ' entry-lifted' : ''),
    grip: (x: T, i: number) => (
      <button
        type="button"
        className="entry-grip"
        aria-label={t('arrange.handle', { name: o.nameOf(x) })}
        title={t('arrange.grip')}
        onPointerDown={(ev) => begin(ev, i)}
        onKeyDown={(ev) => onKeyDown(ev, x, i)}
        // A long press on a phone would open a menu over the drag.
        onContextMenu={(ev) => ev.preventDefault()}
      >
        <Icon name="grip" size={18} />
      </button>
    ),
    /** The bin and the floating copy, whose looks the list decides. */
    overlay: (look: (x: T) => { className: string; content: ReactNode }) => {
      const ghost = drag && look(drag.item);
      return (
        <>
          <span className="arrange-said" role="status">
            {said}
          </span>
          {drag &&
            ghost &&
            createPortal(
              <>
                <div ref={bin} className={`drop-bin${drag.overBin ? ' over' : ''}`}>
                  <Icon name="trash" size={24} />
                  {drag.overBin ? t('arrange.release') : t('arrange.bin')}
                </div>
                <div className={`entry entry-ghost ${ghost.className}${drag.overBin ? ' over' : ''}`} style={drag.ghost} aria-hidden="true">
                  {ghost.content}
                </div>
              </>,
              // An open dialog covers everything outside it.
              (o.inDialog && list.current?.closest('dialog')) || document.body,
            )}
        </>
      );
    },
  };
}
