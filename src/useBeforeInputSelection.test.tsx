import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useEffect, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useBeforeInputSelection } from "./useBeforeInputSelection";

type Consume = () => { start: number; end: number } | undefined;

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
    expect(latestConsume?.()).toEqual({ start: 1, end: 2 });
    expect(latestConsume?.()).toBeUndefined();
  });

  it("reattaches when the form element is replaced and ignores the old one", () => {
    render(<Harness />);
    const first = nominalInput();
    first.setSelectionRange(0, 5);
    fireBeforeInput(first);
    expect(latestConsume?.()).toEqual({ start: 0, end: 5 });

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    expect(screen.queryByLabelText("nominal")).toBeNull();
    // Dispatching on the detached element must not capture anything.
    fireBeforeInput(first);
    expect(latestConsume?.()).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    const second = nominalInput();
    expect(second).not.toBe(first);
    second.setSelectionRange(2, 3);
    fireBeforeInput(second);
    expect(latestConsume?.()).toEqual({ start: 2, end: 3 });
  });

  it("attaches when the form first appears after starting hidden", () => {
    render(<Harness initiallyVisible={false} />);
    expect(screen.queryByLabelText("nominal")).toBeNull();
    expect(latestConsume?.()).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    const input = nominalInput();
    input.setSelectionRange(4, 5);
    fireBeforeInput(input);
    expect(latestConsume?.()).toEqual({ start: 4, end: 5 });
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
    expect(latestConsume?.()).toBeUndefined();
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
    expect(latestConsume?.()).toEqual({ start: 1, end: 2 });
    expect(latestConsume?.()).toBeUndefined();
  });
});
