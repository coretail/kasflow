import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

type CommitFocusTarget =
  | {
      kind: "field";
      form: RefObject<HTMLFormElement | null>;
      name: string;
    }
  | {
      kind: "element";
      element: RefObject<HTMLElement | null>;
    };

function isFocusable(target: HTMLElement) {
  if (!target.isConnected) return false;
  if (target.matches(":disabled")) return false;
  if (target.closest("fieldset[disabled]")) return false;
  return true;
}

/**
 * Restores focus synchronously after React commits the state that follows a
 * validation failure or the appearance of a confirmation target.
 *
 * A requestAnimationFrame scheduled while a form was still saving could fire
 * after the user had already moved focus, stealing it, or could be delayed
 * behind rendering work. A layout effect runs in the same commit that renders
 * the error and re-enables the fieldset, before the browser can process the
 * next user task. The pending target is consumed once and cleared immediately,
 * so StrictMode replays and later unrelated renders never focus it again, and
 * disabled or disconnected targets are skipped rather than focused.
 */
export function useCommitFocus() {
  const pending = useRef<CommitFocusTarget | null>(null);
  const [, setVersion] = useState(0);

  const requestFocus = useCallback((target: CommitFocusTarget) => {
    pending.current = target;
    setVersion((version) => version + 1);
  }, []);

  useLayoutEffect(() => {
    const request = pending.current;
    if (!request) return;
    pending.current = null;
    const target =
      request.kind === "field"
        ? request.form.current?.elements.namedItem(request.name)
        : request.element.current;
    if (!(target instanceof HTMLElement)) return;
    if (!isFocusable(target)) return;
    target.focus();
  });

  return requestFocus;
}
