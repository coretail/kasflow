import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";

interface PendingCaret {
  field: string;
  value: unknown;
  caret: number;
}

/**
 * Restores the caret synchronously after React commits a formatted money
 * value, via useLayoutEffect.
 *
 * A requestAnimationFrame scheduled by an edit can fire after the user has
 * already changed the selection (Ctrl+A, arrow keys, mouse) without any
 * intervening value change, collapsing or moving that newer selection and
 * corrupting the next typed amount. A layout effect instead runs inside
 * the same commit as the edit itself — before the browser can process the
 * next user task — so no asynchronous callback is ever left pending to
 * overwrite a later selection. The pending caret is also consumed and
 * cleared here, only applies when the committed draft still holds the
 * exact value it was scheduled for, and only moves the caret while that
 * field still has focus. Nothing is scheduled on timers, so unmount and
 * StrictMode remounts have nothing to leak.
 */
export function useCaretRestore<T extends object>(
  formRef: RefObject<HTMLFormElement | null>,
  values: T,
): (field: string, value: unknown, caret: number) => void {
  const pending = useRef<PendingCaret | null>(null);

  const schedule = useCallback(
    (field: string, value: unknown, caret: number) => {
      pending.current = { field, value, caret };
    },
    [],
  );

  useLayoutEffect(() => {
    const restore = pending.current;
    if (!restore) return;
    pending.current = null;
    if ((values as Record<string, unknown>)[restore.field] !== restore.value) {
      return;
    }
    const input = formRef.current?.elements.namedItem(restore.field);
    if (!(input instanceof HTMLInputElement)) return;
    if (document.activeElement !== input) return;
    try {
      input.setSelectionRange(restore.caret, restore.caret);
    } catch {
      // Inputs that do not support selection keep the browser caret.
    }
  }, [formRef, values]);

  return schedule;
}
