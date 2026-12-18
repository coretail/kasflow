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

function setup(): GoldPriceCacheRepository {
  const db = createDatabase("gold-price-cache-test", {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  databases.push(db);
  return createGoldPriceCacheRepository(db);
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

  it("keeps the public cache out of private entity schemas", () => {
    expect(Object.keys(entitySchemas)).not.toContain("goldPriceCache");
  });
});
