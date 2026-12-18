import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GoldPriceCacheRepository,
  GoldPriceCacheSnapshot,
} from "../data/gold-price-cache";
import {
  completeGoldPrices,
  partialGoldPrices,
} from "../domain/fixtures/gold-prices";
import { parseGoldPrices, type GoldPricesFile } from "../domain/gold-prices";
import { useGoldPrices } from "./gold-price-context";
import GoldPriceProvider from "./GoldPriceProvider";

const at10 = new Date("2026-12-18T03:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at10);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function jsonResponse(file: GoldPricesFile): Response {
  return new Response(JSON.stringify(file), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function memoryRepository(
  initial: GoldPriceCacheSnapshot = { points: [], generatedAt: null },
): GoldPriceCacheRepository {
  let snapshot = structuredClone(initial);
  const listeners = new Set<(value: GoldPriceCacheSnapshot) => void>();
  return {
    read: async () => structuredClone(snapshot),
    write: async (file, { today, now }) => {
      const validated = parseGoldPrices(file, { today, now });
      if (
        snapshot.generatedAt !== null &&
        Date.parse(validated.generatedAt) < Date.parse(snapshot.generatedAt)
      ) {
        return "stale";
      }
      snapshot = {
        points: structuredClone(validated.prices),
        generatedAt: validated.generatedAt,
      };
      const value = structuredClone(snapshot);
      for (const listener of listeners) listener(value);
      return "written";
    },
    observe(onValue) {
      listeners.add(onValue);
      queueMicrotask(() => {
        if (listeners.has(onValue)) onValue(structuredClone(snapshot));
      });
      return () => {
        listeners.delete(onValue);
      };
    },
  };
}

function renderPrices(repository: GoldPriceCacheRepository) {
  return renderHook(() => useGoldPrices(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <GoldPriceProvider repository={repository}>{children}</GoldPriceProvider>
    ),
  });
}

describe("gold price cache provider", () => {
  it("reads the cached snapshot before the network response and updates after refresh", async () => {
    const initial = {
      points: partialGoldPrices.prices,
      generatedAt: partialGoldPrices.generatedAt,
    };
    const repository = memoryRepository(initial);
    let resolveFetch: (response: Response) => void = () => {};
    const fetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetcher);

    const { result, unmount } = renderPrices(repository);
    await waitFor(() =>
      expect(result.current.state).toEqual({
        status: "ready",
        snapshot: initial,
      }),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.current.refreshStatus).toBe("refreshing");

    await act(async () => {
      resolveFetch(jsonResponse(completeGoldPrices));
    });
    await waitFor(() =>
      expect(result.current.state).toEqual({
        status: "ready",
        snapshot: {
          points: completeGoldPrices.prices,
          generatedAt: completeGoldPrices.generatedAt,
        },
      }),
    );
    expect(result.current.refreshStatus).toBe("updated");
    unmount();
  });

  it("shows an empty cache without fetching for a new offline profile", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const repository = memoryRepository();
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const { result, unmount } = renderPrices(repository);
    await waitFor(() =>
      expect(result.current.state).toEqual({
        status: "ready",
        snapshot: { points: [], generatedAt: null },
      }),
    );
    await waitFor(() => expect(result.current.refreshStatus).toBe("offline"));
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current.refreshError).toBeNull();
    unmount();
  });

  it("keeps a four-day-old cache offline with its original publication date", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const oldPoint = {
      ...partialGoldPrices.prices[0]!,
      publishedDate: "2026-12-14",
      fetchedAt: "2026-12-14T03:00:00.000Z",
    };
    const initial = {
      points: [oldPoint],
      generatedAt: "2026-12-14T03:00:00.000Z",
    };
    const repository = memoryRepository(initial);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const { result, unmount } = renderPrices(repository);
    await waitFor(() =>
      expect(result.current.state).toEqual({
        status: "ready",
        snapshot: initial,
      }),
    );
    await waitFor(() => expect(result.current.refreshStatus).toBe("offline"));
    expect(fetcher).not.toHaveBeenCalled();
    unmount();
  });

  it("recovers after a failed refresh when coming back online", async () => {
    const initial = {
      points: partialGoldPrices.prices,
      generatedAt: partialGoldPrices.generatedAt,
    };
    const repository = memoryRepository(initial);
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Jaringan terputus"))
      .mockResolvedValueOnce(jsonResponse(completeGoldPrices));
    vi.stubGlobal("fetch", fetcher);

    const { result, unmount } = renderPrices(repository);
    await waitFor(() => expect(result.current.refreshStatus).toBe("failed"));
    expect(result.current.refreshError).toContain("Jaringan terputus");
    expect(result.current.state).toEqual({
      status: "ready",
      snapshot: initial,
    });

    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(result.current.refreshStatus).toBe("updated"));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.current.refreshError).toBeNull();
    expect(result.current.state).toEqual({
      status: "ready",
      snapshot: {
        points: completeGoldPrices.prices,
        generatedAt: completeGoldPrices.generatedAt,
      },
    });
    unmount();
  });

  it("coalesces simultaneous refresh requests into one public fetch", async () => {
    const repository = memoryRepository();
    let resolveFetch: (response: Response) => void = () => {};
    const fetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetcher);

    const { result, unmount } = renderPrices(repository);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const first = result.current.refresh();
    const second = result.current.refresh();
    expect(first).toBe(second);
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFetch(jsonResponse(completeGoldPrices));
    });
    await expect(first).resolves.toMatchObject({ status: "updated" });
    await expect(second).resolves.toMatchObject({ status: "updated" });
    unmount();
  });

  it("refreshes when active on a new Jakarta day", async () => {
    vi.setSystemTime(new Date("2026-12-18T16:59:59.000Z")); // 23:59:59 WIB
    const repository = memoryRepository();
    const fetcher = vi.fn(async () => jsonResponse(completeGoldPrices));
    vi.stubGlobal("fetch", fetcher);

    const { result, unmount } = renderPrices(repository);
    await waitFor(() => expect(result.current.refreshStatus).toBe("updated"));
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.setSystemTime(new Date("2026-12-18T17:00:01.000Z")); // next Jakarta day
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    unmount();
  });

  it("checks after the publication schedule while open and cleans up listeners and timers", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T02:00:00.000Z")); // 09:00 WIB
    const addWindow = vi.spyOn(window, "addEventListener");
    const removeWindow = vi.spyOn(window, "removeEventListener");
    const repository = memoryRepository();
    const older = structuredClone(completeGoldPrices);
    older.generatedAt = "2026-12-17T03:00:00.000Z";
    older.prices = older.prices.map((price) => ({
      ...price,
      publishedDate: "2026-12-17",
      fetchedAt: "2026-12-17T02:55:00.000Z",
    }));
    const fetcher = vi.fn(async () => jsonResponse(older));
    vi.stubGlobal("fetch", fetcher);

    const { result, unmount } = renderPrices(repository);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.current.refreshStatus).toBe("updated");
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(65 * 60 * 1000); // 10:05 WIB
    });
    expect(fetcher).toHaveBeenCalledTimes(2);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(removeWindow).toHaveBeenCalledWith("online", expect.any(Function));
    expect(removeWindow).toHaveBeenCalledWith("offline", expect.any(Function));
    expect(
      addWindow.mock.calls.filter(([event]) => event === "online"),
    ).toHaveLength(1);
  });
});
