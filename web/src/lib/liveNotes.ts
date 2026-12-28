import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';

// Notes attached to entries, deposits and goals live in note_me, where they can be deleted.
// Pages ask which ones still open, and stop linking to the rest. Until note_me has
// answered (or when it can't be reached), links stay as they are.

const CHUNK = 200;
let gone: ReadonlySet<string> = new Set();
const subs = new Set<() => void>();

const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => void subs.delete(fn);
};

/** Notes known to be deleted or in the trash. */
export function useGoneNotes(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => gone);
}

/** `gone` after note_me said which of the asked notes are live. */
export function afterCheck(before: ReadonlySet<string>, asked: string[], live: string[]): ReadonlySet<string> {
  const alive = new Set(live);
  const next = new Set(before);
  for (const id of asked) alive.has(id) ? next.delete(id) : next.add(id);
  return next;
}

async function check(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += CHUNK) {
    const asked = ids.slice(i, i + CHUNK);
    try {
      gone = afterCheck(gone, asked, (await api.liveNotes(asked)).note_ids);
    } catch {
      return; // keep the links; the next look asks again
    }
    subs.forEach((fn) => fn());
  }
}

/** Checks these notes now, and again when the person comes back to the page (a note may have been deleted meanwhile). */
export function useCheckNotes(enabled: boolean, noteIds: (string | null)[]): void {
  const key = enabled ? [...new Set(noteIds.filter((id) => id !== null))].sort().join(',') : '';
  useEffect(() => {
    if (!key) return;
    const run = () => {
      if (document.visibilityState === 'visible') void check(key.split(','));
    };
    run();
    document.addEventListener('visibilitychange', run);
    window.addEventListener('pageshow', back);
    function back(e: PageTransitionEvent) {
      if (e.persisted) run(); // the browser's Back button brought the old page back as it was
    }
    return () => {
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('pageshow', back);
    };
  }, [key]);
}
