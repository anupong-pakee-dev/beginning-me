import { useSyncExternalStore } from 'react';

// Status notices that pop up over any page (saved, deleted, offline …).
// Forms still show their own errors next to the fields; notices are for things that
// happen after a click and need no answer.

export type NoticeKind = 'success' | 'error' | 'warning' | 'info';

export interface Notice {
  id: number;
  kind: NoticeKind;
  title?: string;
  message: string;
  action?: { label: string; run: () => void };
  /** Milliseconds on screen; null stays until closed (or replaced by key). */
  duration: number | null;
  /** A notice with the same key replaces the older one (e.g. offline → online). */
  key?: string;
}

export type NoticeInput = Omit<Notice, 'id' | 'kind' | 'duration'> & { kind?: NoticeKind; duration?: number | null };

const DEFAULT_MS: Record<NoticeKind, number> = { success: 4500, info: 5500, warning: 7000, error: 8000 };
const MAX = 4;

let notices: Notice[] = [];
let nextId = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((fn) => fn());

export function notify(input: NoticeInput): number {
  const kind = input.kind ?? 'info';
  const n: Notice = { ...input, kind, id: nextId++, duration: input.duration === undefined ? DEFAULT_MS[kind] : input.duration };
  const rest = n.key ? notices.filter((x) => x.key !== n.key) : notices;
  notices = [...rest, n].slice(-MAX);
  emit();
  return n.id;
}

notify.success = (message: string, more?: Omit<NoticeInput, 'message' | 'kind'>) => notify({ ...more, message, kind: 'success' });
notify.error = (message: string, more?: Omit<NoticeInput, 'message' | 'kind'>) => notify({ ...more, message, kind: 'error' });
notify.warning = (message: string, more?: Omit<NoticeInput, 'message' | 'kind'>) => notify({ ...more, message, kind: 'warning' });
notify.info = (message: string, more?: Omit<NoticeInput, 'message' | 'kind'>) => notify({ ...more, message, kind: 'info' });

export function dismissNotice(id: number): void {
  notices = notices.filter((n) => n.id !== id);
  emit();
}

export function dismissNoticeKey(key: string): void {
  notices = notices.filter((n) => n.key !== key);
  emit();
}

export function useNotices(): Notice[] {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    () => notices,
  );
}
