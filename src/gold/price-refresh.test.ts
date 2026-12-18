// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase } from "../data/database";
import {
  createGoldPriceCacheRepository,
  type GoldPriceCacheRepository,
} from "../data/gold-price-cache";
import { completeGoldPrices } from "../domain/fixtures/gold-prices";
import {
  msUntilNextGoldPriceCheck,
  nextGoldPriceCheckAt,
  PUBLIC_GOLD_PRICES_PATH,
  refreshGoldPrices,
} from "./price-refresh";

const today = "2026-12-18";
const clock = () => new Date("2026-12-18T06:00:00.000Z");
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  vi.unstubAllGlobals();
});

function setup(): GoldPriceCacheRepository {
  const db = createDatabase("gold-price-refresh-test", {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  databases.push(db);
  return createGoldPriceCacheRepository(db, {
    clock: () => new Date("2026-12-18T12:00:00.000Z"),
  });
}

function jsonResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("public gold price refresh", () => {
  it("fetches only the public endpoint with privacy-safe options and validates before writing", async () => {
    const cache = setup();
    const fetcher = vi.fn(async () =>
      jsonResponse(JSON.stringify(completeGoldPrices)),
    );

    const result = await refreshGoldPrices({
      repository: cache,
      fetcher: fetcher as unknown as typeof fetch,
      clock,
      online: true,
    });

    expect(result).toEqual({ status: "updated", file: completeGoldPrices });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(PUBLIC_GOLD_PRICES_PATH);
    expect(url).toBe("/gold-prices.json");
    expect(url).not.toMatch(/[?#]|ANTAM|UBS|Galeri/i);
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("omit");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).get("accept")).toBe("application/json");
    expect(Array.from(new Headers(init.headers).keys())).toEqual(["accept"]);

    const snapshot = await cache.read();
    expect(snapshot.points).toEqual(completeGoldPrices.prices);
  });

  it("does not call the network when offline and returns offline", async () => {
    const cache = setup();
    const fetcher = vi.fn();
    const result = await refreshGoldPrices({
      repository: cache,
      fetcher: fetcher as unknown as typeof fetch,
      clock,
      online: false,
    });
    expect(result).toEqual({ status: "offline" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ["HTML SPA fallback", "<!doctype html><html><body>KasFlow</body></html>"],
    ["truncated JSON", '{"schemaVersion":1,"prices":['],
    [
      "invalid contract data",
      JSON.stringify({ schemaVersion: 1, generatedAt: "2026-12-18T03:00:00Z" }),
    ],
  ])("keeps valid cache on corrupt response: %s", async (_, body) => {
    const cache = setup();
    await cache.write(completeGoldPrices, { today });
    const before = await cache.read();
    const fetcher = vi.fn(async () => jsonResponse(body));

    const result = await refreshGoldPrices({
      repository: cache,
      fetcher: fetcher as unknown as typeof fetch,
      clock,
      online: true,
    });

    expect(result).toMatchObject({ status: "failed", kind: "invalid" });
    expect(await cache.read()).toEqual(before);
  });

  it("keeps valid cache on HTTP errors and connection failures", async () => {
    const cache = setup();
    await cache.write(completeGoldPrices, { today });
    const before = await cache.read();

    const httpFailure = await refreshGoldPrices({
      repository: cache,
      fetcher: (async () =>
        new Response("Tidak ada", { status: 404 })) as unknown as typeof fetch,
      clock,
      online: true,
    });
    expect(httpFailure).toMatchObject({ status: "failed", kind: "http" });

    const networkFailure = await refreshGoldPrices({
      repository: cache,
      fetcher: (async () => {
        throw new TypeError("Jaringan terputus");
      }) as unknown as typeof fetch,
      clock,
      online: true,
    });
    expect(networkFailure).toMatchObject({
      status: "failed",
      kind: "network",
    });
    expect(await cache.read()).toEqual(before);
  });

  it("keeps valid cache when a response has future timestamp metadata", async () => {
    const cache = setup();
    await cache.write(completeGoldPrices, { today });
    const before = await cache.read();
    const future = structuredClone(completeGoldPrices);
    future.generatedAt = "2099-01-01T00:00:00.000Z";
    future.prices[0]!.fetchedAt = "2098-12-31T00:00:00.000Z";
    const result = await refreshGoldPrices({
      repository: cache,
      fetcher: (async () =>
        jsonResponse(JSON.stringify(future))) as unknown as typeof fetch,
      clock,
      online: true,
    });
    expect(result).toMatchObject({ status: "failed", kind: "invalid" });
    expect(await cache.read()).toEqual(before);
  });

  it("returns stale instead of overwriting newer cache data", async () => {
    const cache = setup();
    const newer = structuredClone(completeGoldPrices);
    newer.generatedAt = "2026-12-18T05:00:00.000Z";
    newer.prices[0]!.sellPerGram = 2_515_000;
    const older = structuredClone(completeGoldPrices);
    older.generatedAt = "2026-12-18T04:00:00.000Z";
    await cache.write(newer, { today });

    const result = await refreshGoldPrices({
      repository: cache,
      fetcher: (async () =>
        jsonResponse(JSON.stringify(older))) as unknown as typeof fetch,
      clock,
      online: true,
    });
    expect(result.status).toBe("stale");
    expect((await cache.read()).points[0]?.sellPerGram).toBe(2_515_000);
  });

  it("schedules checks after the Jakarta publication slots and rolls to the next day", () => {
    const beforeFirst = new Date("2026-12-18T02:00:00.000Z"); // 09:00 WIB
    expect(nextGoldPriceCheckAt(beforeFirst).toISOString()).toBe(
      "2026-12-18T03:05:00.000Z",
    );
    expect(msUntilNextGoldPriceCheck(beforeFirst)).toBe(65 * 60 * 1000);

    const afterFirst = new Date("2026-12-18T03:05:00.000Z");
    expect(nextGoldPriceCheckAt(afterFirst).toISOString()).toBe(
      "2026-12-18T06:05:00.000Z",
    );

    const afterSecond = new Date("2026-12-18T07:00:00.000Z"); // 14:00 WIB
    expect(nextGoldPriceCheckAt(afterSecond).toISOString()).toBe(
      "2026-12-18T09:05:00.000Z",
    );

    const afterLast = new Date("2026-12-18T09:05:00.000Z"); // 16:05 WIB
    expect(nextGoldPriceCheckAt(afterLast).toISOString()).toBe(
      "2026-12-19T03:05:00.000Z",
    );
    expect(() => nextGoldPriceCheckAt(new Date("invalid"))).toThrow(RangeError);
  });
});
