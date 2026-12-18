// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { completeGoldPrices } from "../domain/fixtures/gold-prices";
import type { GoldPricesFile } from "../domain/gold-prices";
import { createDatabase } from "./database";
import {
  createGoldPriceCacheRepository,
  type GoldPriceCacheRepository,
} from "./gold-price-cache";
import { entitySchemas } from "./schema";

const today = "2026-12-18";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

const defaultNow = new Date("2026-12-18T12:00:00.000Z");

function setupWithDb(clock = () => defaultNow) {
  const indexedDB = new IDBFactory();
  const db = createDatabase("gold-price-cache-test", {
    indexedDB,
    IDBKeyRange,
  });
  databases.push(db);
  return {
    db,
    indexedDB,
    cache: createGoldPriceCacheRepository(db, { clock }),
  };
}

function setup(): GoldPriceCacheRepository {
  return setupWithDb().cache;
}

function fileWith(
  prices: GoldPricesFile["prices"],
  generatedAt: string,
): GoldPricesFile {
  return { schemaVersion: 1, generatedAt, prices };
}

function point(
  brand: GoldPricesFile["prices"][number]["brand"],
  publishedDate: string,
  sellPerGram: number,
  buybackPerGram: number,
  fetchedAt: string,
): GoldPricesFile["prices"][number] {
  return {
    brand,
    source: "fixture",
    publishedDate,
    sellPerGram,
    buybackPerGram,
    fetchedAt,
  };
}

function updatedFile(generatedAt: string, sellPerGram: number): GoldPricesFile {
  const file = structuredClone(completeGoldPrices);
  file.generatedAt = generatedAt;
  file.prices[0]!.sellPerGram = sellPerGram;
  return file;
}

describe("public gold price cache", () => {
  it("writes validated snapshots to the compound-key public store and observes updates", async () => {
    const cache = setup();
    expect(await cache.read()).toEqual({ points: [], generatedAt: null });

    await expect(cache.write(completeGoldPrices, { today })).resolves.toBe(
      "written",
    );
    const snapshot = await cache.read();
    expect(snapshot.generatedAt).toBe(completeGoldPrices.generatedAt);
    expect(snapshot.points).toEqual(completeGoldPrices.prices);

    const onValue = vi.fn();
    const onError = vi.fn();
    const unsubscribe = cache.observe(onValue, onError);
    try {
      await vi.waitFor(() =>
        expect(onValue).toHaveBeenLastCalledWith(snapshot),
      );
      const newer = updatedFile("2026-12-18T05:00:00.000Z", 2_515_000);
      await expect(cache.write(newer, { today })).resolves.toBe("written");
      await vi.waitFor(() =>
        expect(onValue).toHaveBeenLastCalledWith({
          points: newer.prices,
          generatedAt: newer.generatedAt,
        }),
      );
      expect(onError).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it("keeps newer data when a late older response arrives and rejects invalid snapshots", async () => {
    const cache = setup();
    const newer = updatedFile("2026-12-18T05:00:00.000Z", 2_515_000);
    const older = updatedFile("2026-12-18T04:00:00.000Z", 2_500_000);
    await cache.write(newer, { today });

    await expect(cache.write(older, { today })).resolves.toBe("stale");
    const afterStale = await cache.read();
    expect(afterStale.generatedAt).toBe(newer.generatedAt);
    expect(afterStale.points[0]?.sellPerGram).toBe(2_515_000);

    const invalid = structuredClone(newer);
    invalid.generatedAt = "2026-12-18T06:00:00.000Z";
    invalid.prices[0]!.sellPerGram = 0;
    await expect(cache.write(invalid, { today })).rejects.toThrow();
    expect(await cache.read()).toEqual(afterStale);
  });

  it("merges partial responses without removing missing brands or losing metadata", async () => {
    const { cache } = setupWithDb();
    await cache.write(completeGoldPrices, { today });
    const partial = structuredClone(completeGoldPrices);
    partial.generatedAt = "2026-12-18T04:00:00.000Z";
    partial.prices = [
      {
        ...partial.prices[0]!,
        sellPerGram: 2_510_000,
        fetchedAt: "2026-12-18T03:59:00.000Z",
      },
    ];

    await expect(cache.write(partial, { today })).resolves.toBe("written");
    const snapshot = await cache.read();
    expect(snapshot.generatedAt).toBe(partial.generatedAt);
    expect(snapshot.points.map((row) => row.brand)).toEqual([
      "ANTAM",
      "UBS",
      "Galeri 24",
    ]);
    expect(snapshot.points[0]).toMatchObject({
      sellPerGram: 2_510_000,
      fetchedAt: "2026-12-18T03:59:00.000Z",
    });
    expect(snapshot.points[1]).toMatchObject({
      sellPerGram: 2_450_000,
      fetchedAt: completeGoldPrices.prices[1]!.fetchedAt,
    });
    expect(snapshot.points[2]!.buybackPerGram).toBe(2_100_000);
  });

  it("keeps valid snapshots on an empty response and rejects a later older response", async () => {
    const { cache } = setupWithDb();
    await cache.write(completeGoldPrices, { today });
    const partial = structuredClone(completeGoldPrices);
    partial.generatedAt = "2026-12-18T04:00:00.000Z";
    partial.prices = [
      {
        ...partial.prices[0]!,
        sellPerGram: 2_510_000,
        fetchedAt: "2026-12-18T03:59:00.000Z",
      },
    ];
    await cache.write(partial, { today });

    const empty = fileWith([], "2026-12-18T05:00:00.000Z");
    await expect(cache.write(empty, { today })).resolves.toBe("written");
    const afterEmpty = await cache.read();
    expect(afterEmpty.generatedAt).toBe(empty.generatedAt);
    expect(afterEmpty.points).toHaveLength(3);
    expect(afterEmpty.points[0]?.sellPerGram).toBe(2_510_000);
    expect(afterEmpty.points[1]?.sellPerGram).toBe(2_450_000);

    const older = structuredClone(completeGoldPrices);
    older.generatedAt = "2026-12-18T04:30:00.000Z";
    older.prices[0]!.sellPerGram = 2_500_000;
    await expect(cache.write(older, { today })).resolves.toBe("stale");
    expect(await cache.read()).toEqual(afterEmpty);
  });

  it("allows same-date corrections with newer metadata and ignores older partial responses", async () => {
    const { cache } = setupWithDb();
    await cache.write(completeGoldPrices, { today });
    const correction = structuredClone(completeGoldPrices);
    correction.generatedAt = "2026-12-18T04:00:00.000Z";
    correction.prices = [
      {
        ...correction.prices[0]!,
        sellPerGram: 2_520_000,
        buybackPerGram: 2_210_000,
        fetchedAt: "2026-12-18T03:59:00.000Z",
      },
    ];
    await expect(cache.write(correction, { today })).resolves.toBe("written");
    const afterCorrection = await cache.read();
    expect(afterCorrection.points).toHaveLength(3);
    expect(
      afterCorrection.points.filter((row) => row.brand === "ANTAM"),
    ).toEqual([correction.prices[0]]);

    const older = structuredClone(correction);
    older.generatedAt = "2026-12-18T03:30:00.000Z";
    older.prices[0]!.sellPerGram = 2_490_000;
    older.prices[0]!.fetchedAt = "2026-12-18T03:25:00.000Z";
    await expect(cache.write(older, { today })).resolves.toBe("stale");
    expect(await cache.read()).toEqual(afterCorrection);
  });

  it("applies inclusive 30-day retention while keeping each brand's latest older point", async () => {
    const { cache } = setupWithDb();
    const generatedAt = "2026-12-18T03:00:00.000Z";
    const oldFile = fileWith(
      [
        point(
          "ANTAM",
          "2026-11-18",
          2_400_000,
          2_100_000,
          "2026-11-18T03:00:00Z",
        ),
        point(
          "ANTAM",
          "2026-11-19",
          2_410_000,
          2_110_000,
          "2026-11-19T03:00:00Z",
        ),
        point(
          "ANTAM",
          "2026-12-01",
          2_430_000,
          2_130_000,
          "2026-12-01T03:00:00Z",
        ),
        point(
          "UBS",
          "2026-11-01",
          2_300_000,
          2_000_000,
          "2026-11-01T03:00:00Z",
        ),
        point(
          "Galeri 24",
          "2026-12-17",
          2_350_000,
          2_050_000,
          "2026-12-17T03:00:00Z",
        ),
      ],
      generatedAt,
    );
    await cache.write(oldFile, { today });
    const first = await cache.read();
    expect(first.points.map((row) => [row.brand, row.publishedDate])).toEqual([
      ["ANTAM", "2026-11-19"],
      ["ANTAM", "2026-12-01"],
      ["UBS", "2026-11-01"],
      ["Galeri 24", "2026-12-17"],
    ]);

    const nextDayEmpty = fileWith([], "2026-12-19T03:00:00.000Z");
    const nextDayNow = new Date("2026-12-19T05:00:00.000Z");
    await cache.write(nextDayEmpty, { today: "2026-12-19", now: nextDayNow });
    const second = await cache.read({ now: nextDayNow });
    expect(second.points.map((row) => [row.brand, row.publishedDate])).toEqual([
      ["ANTAM", "2026-12-01"],
      ["UBS", "2026-11-01"],
      ["Galeri 24", "2026-12-17"],
    ]);
  });

  it("keeps the previous cache after a failed write and produces a consistent snapshot after reload", async () => {
    const { db, indexedDB, cache } = setupWithDb();
    await cache.write(completeGoldPrices, { today });
    const before = await cache.read();
    const table = db.table("goldPriceCache");
    const mutableTable = table as unknown as {
      bulkPut: (items: unknown[]) => Promise<unknown>;
    };
    const originalBulkPut = mutableTable.bulkPut.bind(table);
    mutableTable.bulkPut = async () => {
      throw new Error("gagal tulis sintetis");
    };
    const newer = updatedFile("2026-12-18T05:00:00.000Z", 2_515_000);
    await expect(cache.write(newer, { today })).rejects.toMatchObject({
      code: "storage",
    });
    mutableTable.bulkPut = originalBulkPut;
    expect(await cache.read()).toEqual(before);

    const partial = structuredClone(newer);
    partial.prices = [newer.prices[0]!];
    await cache.write(partial, { today });
    const afterPartial = await cache.read();
    db.close();
    const reopened = createDatabase("gold-price-cache-test", {
      indexedDB,
      IDBKeyRange,
    });
    databases.push(reopened);
    expect(await createGoldPriceCacheRepository(reopened).read()).toEqual(
      afterPartial,
    );
  });

  it("recovers cache rows with future timestamps while retaining other valid rows", async () => {
    const { db, indexedDB, cache } = setupWithDb();
    await db.open();
    const table = db.table("goldPriceCache");
    const valid = {
      ...point(
        "UBS",
        "2026-12-17",
        2_450_000,
        2_150_000,
        "2026-12-17T02:55:00.000Z",
      ),
      generatedAt: "2026-12-17T03:00:00.000Z",
    };
    const futureGenerated = {
      ...point(
        "ANTAM",
        "2026-12-18",
        2_500_000,
        2_200_000,
        "2026-12-18T02:55:00.000Z",
      ),
      generatedAt: "2099-01-01T00:00:00.000Z",
    };
    const futureFetched = {
      ...point(
        "Galeri 24",
        "2026-12-18",
        2_400_000,
        2_100_000,
        "2099-01-01T00:00:00.000Z",
      ),
      generatedAt: "2026-12-18T03:00:00.000Z",
    };
    await table.bulkPut([valid, futureGenerated, futureFetched]);

    const recovered = await cache.read();
    expect(recovered).toEqual({
      points: [
        {
          brand: "UBS",
          source: "fixture",
          publishedDate: "2026-12-17",
          sellPerGram: 2_450_000,
          buybackPerGram: 2_150_000,
          fetchedAt: "2026-12-17T02:55:00.000Z",
        },
      ],
      generatedAt: "2026-12-17T03:00:00.000Z",
    });
    expect(await table.count()).toBe(1);

    const fresh = structuredClone(completeGoldPrices);
    fresh.generatedAt = "2026-12-18T04:00:00.000Z";
    const freshNow = new Date("2026-12-18T04:05:00.000Z");
    await expect(cache.write(fresh, { today, now: freshNow })).resolves.toBe(
      "written",
    );
    const updated = await cache.read({ now: freshNow });
    expect(updated.generatedAt).toBe(fresh.generatedAt);
    expect(updated.points.map((row) => [row.brand, row.publishedDate])).toEqual(
      [
        ["ANTAM", "2026-12-18"],
        ["UBS", "2026-12-17"],
        ["UBS", "2026-12-18"],
        ["Galeri 24", "2026-12-18"],
      ],
    );
    expect(
      (await table.toArray()).some((row) =>
        String((row as { generatedAt?: string }).generatedAt).startsWith(
          "2099",
        ),
      ),
    ).toBe(false);
    db.close();
    const reopened = createDatabase("gold-price-cache-test", {
      indexedDB,
      IDBKeyRange,
    });
    databases.push(reopened);
    expect(
      await createGoldPriceCacheRepository(reopened, {
        clock: () => freshNow,
      }).read(),
    ).toEqual(updated);
  });

  it("recovers an entirely poisoned cache and accepts a valid response afterwards", async () => {
    const { db, cache } = setupWithDb();
    await db.open();
    await db.table("goldPriceCache").bulkPut([
      {
        ...point(
          "ANTAM",
          "2026-12-18",
          2_500_000,
          2_200_000,
          "2026-12-18T02:55:00.000Z",
        ),
        generatedAt: "2099-01-01T00:00:00.000Z",
      },
    ]);
    expect(await cache.read()).toEqual({ points: [], generatedAt: null });
    expect(await db.table("goldPriceCache").count()).toBe(0);

    await expect(cache.write(completeGoldPrices, { today })).resolves.toBe(
      "written",
    );
    expect(await cache.read()).toEqual({
      points: completeGoldPrices.prices,
      generatedAt: completeGoldPrices.generatedAt,
    });
  });

  it("rejects future metadata before writing and keeps the previous snapshot", async () => {
    const { cache } = setupWithDb();
    await cache.write(completeGoldPrices, { today });
    const before = await cache.read();
    const future = structuredClone(completeGoldPrices);
    future.generatedAt = "2099-01-01T00:00:00.000Z";
    await expect(cache.write(future, { today })).rejects.toThrow(RangeError);
    const badFetched = structuredClone(completeGoldPrices);
    badFetched.generatedAt = "2026-12-18T04:00:00.000Z";
    badFetched.prices[0]!.fetchedAt = "2026-12-18T04:30:00.000Z";
    await expect(
      cache.write(badFetched, {
        today,
        now: new Date("2026-12-18T05:00:00.000Z"),
      }),
    ).rejects.toThrow(RangeError);
    expect(await cache.read()).toEqual(before);
  });

  it("keeps the public cache out of private entity schemas", () => {
    expect(Object.keys(entitySchemas)).not.toContain("goldPriceCache");
  });
});
