import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useEffect, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useBeforeInputSelection } from "./useBeforeInputSelection";

type Consume = (
  input?: HTMLInputElement,
) => { start: number; end: number } | undefined;

let latestConsume: Consume | undefined;

function Harness({ initiallyVisible = true }: { initiallyVisible?: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const { attachForm, consumeSelectionBefore } =
    useBeforeInputSelection(formRef);
  useEffect(() => {
    latestConsume = consumeSelectionBefore;
  });
  const [visible, setVisible] = useState(initiallyVisible);
  return (
    <>
      {visible ? (
        <form ref={attachForm}>
          <input
            aria-label="nominal"
            data-money-input=""
            defaultValue="1.250"
          />
          <input aria-label="biaya" data-money-input="" defaultValue="12.500" />
        </form>
      ) : (
        <p>hidden</p>
      )}
      <button type="button" onClick={() => setVisible((value) => !value)}>
        toggle
      </button>
    </>
  );
}

function fireBeforeInput(input: HTMLInputElement) {
  input.dispatchEvent(new Event("beforeinput", { bubbles: true }));
}

function nominalInput() {
  return screen.getByLabelText("nominal") as HTMLInputElement;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useBeforeInputSelection lifecycle", () => {
  it("attaches on mount, captures once, and clears on consume", () => {
    render(<Harness />);
    const input = nominalInput();
    input.setSelectionRange(1, 2);
    fireBeforeInput(input);
    expect(latestConsume?.(input)).toEqual({ start: 1, end: 2 });
    expect(latestConsume?.(input)).toBeUndefined();
  });

  it("reattaches when the form element is replaced and ignores the old one", () => {
    render(<Harness />);
    const first = nominalInput();
    first.setSelectionRange(0, 5);
    fireBeforeInput(first);
    expect(latestConsume?.(first)).toEqual({ start: 0, end: 5 });

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    expect(screen.queryByLabelText("nominal")).toBeNull();
    // Dispatching on the detached element must not capture anything.
    fireBeforeInput(first);
    expect(latestConsume?.(first)).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    const second = nominalInput();
    expect(second).not.toBe(first);
    second.setSelectionRange(2, 3);
    fireBeforeInput(second);
    expect(latestConsume?.(second)).toEqual({ start: 2, end: 3 });
  });

  it("attaches when the form first appears after starting hidden", () => {
    render(<Harness initiallyVisible={false} />);
    expect(screen.queryByLabelText("nominal")).toBeNull();
    expect(latestConsume?.()).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    const input = nominalInput();
    input.setSelectionRange(4, 5);
    fireBeforeInput(input);
    expect(latestConsume?.(input)).toEqual({ start: 4, end: 5 });
  });

  it("removes the listener on unmount without leaking duplicates", () => {
    const add = vi.spyOn(EventTarget.prototype, "addEventListener");
    const remove = vi.spyOn(EventTarget.prototype, "removeEventListener");
    const { unmount } = render(<Harness />);
    const input = nominalInput();

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    unmount();

    const added = add.mock.calls.filter(([type]) => type === "beforeinput");
    const removed = remove.mock.calls.filter(
      ([type]) => type === "beforeinput",
    );
    expect(added.length).toBeGreaterThan(0);
    expect(removed).toHaveLength(added.length);
    // The detached input no longer feeds the consumer after unmount.
    fireBeforeInput(input);
    expect(latestConsume?.(input)).toBeUndefined();
  });

  it("still captures under StrictMode double effects", () => {
    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    );
    const input = nominalInput();
    input.setSelectionRange(1, 2);
    fireBeforeInput(input);
    expect(latestConsume?.(input)).toEqual({ start: 1, end: 2 });
    expect(latestConsume?.(input)).toBeUndefined();
  });

  it("expires a capture that no input event consumed (no-op edit)", () => {
    render(<Harness />);
    const input = nominalInput();
    input.value = "12.500";
    input.setSelectionRange(6, 6);
    // A real Delete at the end fires beforeinput but produces no input
    // event and no value change; ending the gesture discards the capture.
    fireBeforeInput(input);
    input.dispatchEvent(new Event("keyup", { bubbles: true }));
    expect(latestConsume?.(input)).toBeUndefined();
    // A later genuine capture still works.
    input.setSelectionRange(2, 3);
    fireBeforeInput(input);
    expect(latestConsume?.(input)).toEqual({ start: 2, end: 3 });
  });

  it("discards a capture at the next gesture boundary or focus loss", () => {
    render(<Harness />);
    const input = nominalInput();
    input.setSelectionRange(1, 2);
    fireBeforeInput(input);
    input.dispatchEvent(new Event("keydown", { bubbles: true }));
    expect(latestConsume?.(input)).toBeUndefined();

    fireBeforeInput(input);
    input.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(latestConsume?.(input)).toBeUndefined();

    fireBeforeInput(input);
    input.dispatchEvent(new Event("focusout", { bubbles: true }));
    expect(latestConsume?.(input)).toBeUndefined();
  });

  it("does not hand a capture to a different field", () => {
    render(<Harness />);
    const nominal = nominalInput();
    const biaya = screen.getByLabelText("biaya") as HTMLInputElement;
    nominal.setSelectionRange(1, 2);
    fireBeforeInput(nominal);
    expect(latestConsume?.(biaya)).toBeUndefined();
    // The mismatched consume also discards the capture.
    expect(latestConsume?.(nominal)).toBeUndefined();
  });
});
