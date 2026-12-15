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
 * The listener follows the form element's identity through a callback
 * ref: the returned `attachForm` must be used as the form's `ref`. The
 * underlying object ref stays current for other consumers, while each
 * new element attaches its own listener and the previous element's
 * listener is removed; any captured selection is discarded whenever the
 * element changes or goes away. This keeps the listener working when the
 * form is unmounted and remounted — for example when privacy mode hides
 * and re-shows the amount fields — or first appears already mounted.
 * Each captured selection is additionally consumed — and cleared — by
 * the next money-field change.
 */
export function useBeforeInputSelection(
  formRef: RefObject<HTMLFormElement | null>,
): {
  attachForm: (element: HTMLFormElement | null) => void;
  consumeSelectionBefore: () => { start: number; end: number } | undefined;
} {
  const captured = useRef<{ start: number; end: number } | null>(null);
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
      captured.current =
        input.selectionStart !== null && input.selectionEnd !== null
          ? { start: input.selectionStart, end: input.selectionEnd }
          : null;
    };
    formElement.addEventListener("beforeinput", handler);
    return () => {
      formElement.removeEventListener("beforeinput", handler);
      captured.current = null;
    };
  }, [formElement]);

  const consumeSelectionBefore = useCallback(() => {
    const selection = captured.current;
    captured.current = null;
    return selection ?? undefined;
  }, []);

  return { attachForm, consumeSelectionBefore };
}
