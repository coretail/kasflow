import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

/**
 * Captures the selection of `data-money-input` fields before the browser
 * applies an edit, so the Rupiah formatter can tell a lone caret from a
 * selected range (and its direction) even when the change event carries
 * no usable metadata.
 *
 * A native `beforeinput` listener is required: in Chromium with React,
 * the synthetic `onBeforeInput` handler does not fire for delete
 * operations (`deleteContentForward`/`deleteContentBackward`), while the
 * native event always fires before the mutation with the pre-edit
 * selection intact.
 *
 * A capture is bound to the exact input element it came from and expires
 * at the next macrotask after the `beforeinput` that produced it. The
 * browser dispatches the matching `input` event as the immediately
 * following user-interaction task — before any timer scheduled from the
 * `beforeinput` handler can fire — so a legitimate capture is still
 * available when the change handler consumes it. A `beforeinput` that
 * changes nothing — Delete at the end of the text, Backspace at the
 * start, or a cancelled edit — produces no `input` event, and its
 * capture is discarded by that timer before any later, unrelated edit
 * can mistake it for deletion evidence. (A microtask expiry would be
 * too eager: Chromium runs `beforeinput` and `input` as separate tasks
 * with a microtask checkpoint between them.) Consuming with a different
 * input discards the capture instead of handing it across fields.
 *
 * The listener follows the form element's identity through a callback
 * ref: the returned `attachForm` must be used as the form's `ref`. The
 * underlying object ref stays current for other consumers, while each
 * new element attaches its own listener and the previous element's
 * listener is removed; any captured selection is discarded whenever the
 * element changes or goes away. This keeps the listener working when the
 * form is unmounted and remounted — for example when privacy mode hides
 * and re-shows the amount fields — or first appears already mounted.
 */
export function useBeforeInputSelection(
  formRef: RefObject<HTMLFormElement | null>,
): {
  attachForm: (element: HTMLFormElement | null) => void;
  consumeSelectionBefore: (
    input?: HTMLInputElement,
  ) => { start: number; end: number } | undefined;
} {
  const captured = useRef<{
    input: HTMLInputElement;
    start: number;
    end: number;
  } | null>(null);
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);

  const attachForm = useCallback(
    (element: HTMLFormElement | null) => {
      formRef.current = element;
      captured.current = null;
      setFormElement(element);
    },
    [formRef],
  );

  useEffect(() => {
    if (!formElement) return;
    const handler = (event: Event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      if (!input.hasAttribute("data-money-input")) return;
      if (input.selectionStart === null || input.selectionEnd === null) {
        captured.current = null;
        return;
      }
      const capture = {
        input,
        start: input.selectionStart,
        end: input.selectionEnd,
      };
      captured.current = capture;
      // Expire at the next macrotask unless this capture is consumed or
      // replaced first; the identity check keeps a stale timer from
      // clearing a newer capture.
      setTimeout(() => {
        if (captured.current === capture) captured.current = null;
      }, 0);
    };
    formElement.addEventListener("beforeinput", handler);
    return () => {
      formElement.removeEventListener("beforeinput", handler);
      captured.current = null;
    };
  }, [formElement]);

  const consumeSelectionBefore = useCallback((input?: HTMLInputElement) => {
    const selection = captured.current;
    captured.current = null;
    if (!selection) return undefined;
    if (input && selection.input !== input) return undefined;
    return { start: selection.start, end: selection.end };
  }, []);

  return { attachForm, consumeSelectionBefore };
}
