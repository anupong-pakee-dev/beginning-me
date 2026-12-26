import { useSyncExternalStore } from 'react';

// Our own "are you sure?" in place of window.confirm: `if (!(await askConfirm({…}))) return;`

export interface ConfirmInput {
  title: string;
  message: string;
  /** Says what happens, e.g. "Delete", never just "OK". */
  confirmLabel: string;
  /** `danger` for things that can't be undone: red button, and focus starts on Cancel. */
  tone?: 'danger' | 'info';
}

export interface ConfirmRequest extends ConfirmInput {
  id: number;
}

let current: ConfirmRequest | null = null;
let settle: ((ok: boolean) => void) | null = null;
let nextId = 1;
const subs = new Set<() => void>();

function set(next: ConfirmRequest | null) {
  current = next;
  subs.forEach((fn) => fn());
}

/** Resolves true only when the person presses the confirm button. */
export function askConfirm(input: ConfirmInput): Promise<boolean> {
  settle?.(false); // only one question at a time
  return new Promise((resolve) => {
    settle = resolve;
    set({ ...input, id: nextId++ });
  });
}

export function answerConfirm(ok: boolean): void {
  const done = settle;
  settle = null;
  if (current) set(null);
  done?.(ok);
}

export const currentConfirm = () => current;

export function useConfirmRequest(): ConfirmRequest | null {
  return useSyncExternalStore((fn) => {
    subs.add(fn);
    return () => subs.delete(fn);
  }, currentConfirm);
}
