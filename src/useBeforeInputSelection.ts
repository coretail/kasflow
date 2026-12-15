import { useCallback, useEffect, useRef, type RefObject } from "react";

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
 * selection intact. The listener is attached to the form (beforeinput
 * bubbles from the field) and removed on cleanup, so StrictMode remounts
 * and form unmounts cannot leak or duplicate it. Each captured selection
 * is consumed — and cleared — by the next money-field change.
 */
export function useBeforeInputSelection(
  formRef: RefObject<HTMLFormElement | null>,
): () => { start: number; end: number } | undefined {
  const captured = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const handler = (event: Event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      if (!input.hasAttribute("data-money-input")) return;
      captured.current =
        input.selectionStart !== null && input.selectionEnd !== null
          ? { start: input.selectionStart, end: input.selectionEnd }
          : null;
    };
    form.addEventListener("beforeinput", handler);
    return () => form.removeEventListener("beforeinput", handler);
  }, [formRef]);

  return useCallback(() => {
    const selection = captured.current;
    captured.current = null;
    return selection ?? undefined;
  }, []);
}
