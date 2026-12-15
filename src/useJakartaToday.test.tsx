import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useJakartaToday } from "./useJakartaToday";

const beforeMidnight = new Date("2026-12-31T16:59:59.000Z"); // 31 Dec 23:59:59 WIB
const afterMidnight = new Date("2027-01-01T00:00:01.000+07:00"); // 1 Jan 00:00:01 WIB

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(beforeMidnight);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("useJakartaToday", () => {
  it("rolls over at Jakarta midnight without any database change", () => {
    const { result, unmount } = renderHook(() => useJakartaToday());
    expect(result.current).toBe("2026-12-31");
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(result.current).toBe("2027-01-01");
    unmount();
  });

  it("refreshes on focus when the device slept past midnight", () => {
    const { result, unmount } = renderHook(() => useJakartaToday());
    vi.setSystemTime(afterMidnight);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(result.current).toBe("2027-01-01");
    unmount();
  });

  it("refreshes on visibilitychange and pageshow after a throttled background tab", () => {
    const { result, unmount } = renderHook(() => useJakartaToday());
    vi.setSystemTime(afterMidnight);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe("2027-01-01");

    vi.setSystemTime(new Date("2027-01-03T00:00:01.000+07:00"));
    act(() => {
      window.dispatchEvent(new Event("pageshow"));
    });
    expect(result.current).toBe("2027-01-03");
    unmount();
  });

  it("shares one timer and listeners across components and removes them on unmount", () => {
    const addWindow = vi.spyOn(window, "addEventListener");
    const removeWindow = vi.spyOn(window, "removeEventListener");
    const addDocument = vi.spyOn(document, "addEventListener");
    const removeDocument = vi.spyOn(document, "removeEventListener");
    const first = renderHook(() => useJakartaToday());
    const second = renderHook(() => useJakartaToday());
    expect(vi.getTimerCount()).toBe(1);

    first.unmount();
    // The second subscriber keeps the shared timer alive.
    expect(vi.getTimerCount()).toBe(1);
    expect(removeWindow).not.toHaveBeenCalledWith("focus", expect.anything());

    second.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(removeWindow).toHaveBeenCalledWith("focus", expect.anything());
    expect(removeWindow).toHaveBeenCalledWith("pageshow", expect.anything());
    expect(removeDocument).toHaveBeenCalledWith(
      "visibilitychange",
      expect.anything(),
    );
    const added = addWindow.mock.calls.filter(([type]) => type === "focus");
    const removed = removeWindow.mock.calls.filter(
      ([type]) => type === "focus",
    );
    expect(added).toHaveLength(1);
    expect(removed).toHaveLength(1);
    expect(addDocument).toHaveBeenCalledTimes(1);
  });

  it("stays correct under StrictMode double effects without leaking", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <StrictMode>{children}</StrictMode>
    );
    const { result, unmount } = renderHook(() => useJakartaToday(), {
      wrapper,
    });
    expect(result.current).toBe("2026-12-31");
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(result.current).toBe("2027-01-01");
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
