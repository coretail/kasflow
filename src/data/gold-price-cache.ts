import { liveQuery, type Dexie } from "dexie";
import { z } from "zod";
import {
  GOLD_PRICE_BRANDS,
  goldPricePointSchema,
  parseGoldPrices,
  type GoldPricePoint,
  type GoldPricesFile,
} from "../domain/gold-prices";
import { createDatabase } from "./database";
import { asStorageError } from "./storage-error";
import type { StorageError } from "./storage-error";

const cachedGoldPriceSchema = goldPricePointSchema.extend({
  generatedAt: z.iso.datetime(),
});

type CachedGoldPriceRow = z.infer<typeof cachedGoldPriceSchema>;

export interface GoldPriceCacheSnapshot {
  points: GoldPricePoint[];
  generatedAt: string | null;
}

export type GoldPriceCacheWrite = "written" | "stale";

export interface GoldPriceCacheRepository {
  read(): Promise<GoldPriceCacheSnapshot>;
  write(
    file: GoldPricesFile,
    options: { today: string },
  ): Promise<GoldPriceCacheWrite>;
  observe(
    onValue: (snapshot: GoldPriceCacheSnapshot) => void,
    onError: (error: StorageError) => void,
  ): () => void;
}

const BRAND_ORDER = new Map(
  GOLD_PRICE_BRANDS.map((brand, index) => [brand, index]),
);
const EMPTY_SNAPSHOT: GoldPriceCacheSnapshot = {
  points: [],
  generatedAt: null,
};

function toPoint(row: CachedGoldPriceRow): GoldPricePoint {
  return {
    brand: row.brand,
    source: row.source,
    publishedDate: row.publishedDate,
    sellPerGram: row.sellPerGram,
    buybackPerGram: row.buybackPerGram,
    fetchedAt: row.fetchedAt,
  };
}

function snapshotFromRows(rows: readonly unknown[]): GoldPriceCacheSnapshot {
  const parsed = rows.flatMap((row) => {
    const result = cachedGoldPriceSchema.safeParse(row);
    return result.success ? [result.data] : [];
  });
  if (parsed.length === 0) return { ...EMPTY_SNAPSHOT, points: [] };

  const generatedAt = parsed.reduce(
    (latest, row) =>
      Date.parse(row.generatedAt) > Date.parse(latest)
        ? row.generatedAt
        : latest,
    parsed[0]!.generatedAt,
  );
  const latestTime = Date.parse(generatedAt);
  const points = parsed
    .filter((row) => Date.parse(row.generatedAt) === latestTime)
    .map(toPoint)
    .sort((a, b) => {
      const brandDifference =
        (BRAND_ORDER.get(a.brand) ?? 0) - (BRAND_ORDER.get(b.brand) ?? 0);
      return brandDifference !== 0
        ? brandDifference
        : a.publishedDate.localeCompare(b.publishedDate);
    });
  return { points, generatedAt };
}

async function cacheCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw asStorageError(error);
  }
}

export function createGoldPriceCacheRepository(
  db: Dexie = createDatabase(),
): GoldPriceCacheRepository {
  const table = db.table("goldPriceCache");

  return {
    read: () =>
      cacheCall(async () => {
        await db.open();
        const rows: unknown[] = await table.toArray();
        return snapshotFromRows(rows);
      }),

    write: async (file, { today }) => {
      const validated = parseGoldPrices(file, { today });
      return cacheCall(async () => {
        await db.open();
        return db.transaction("rw", table, async () => {
          const rows: unknown[] = await table.toArray();
          const existing = snapshotFromRows(rows);
          if (
            existing.generatedAt !== null &&
            Date.parse(validated.generatedAt) < Date.parse(existing.generatedAt)
          ) {
            return "stale";
          }
          await table.clear();
          if (validated.prices.length > 0) {
            await table.bulkPut(
              validated.prices.map((point) => ({
                ...point,
                generatedAt: validated.generatedAt,
              })),
            );
          }
          return "written";
        });
      });
    },

    observe(onValue, onError) {
      let active = true;
      let subscription: { unsubscribe(): void } | undefined;
      void db
        .open()
        .then(() => {
          if (!active) return;
          subscription = liveQuery(() => table.toArray()).subscribe({
            next: (rows: unknown[]) => {
              if (active) onValue(snapshotFromRows(rows));
            },
            error: (error) => {
              if (active) onError(asStorageError(error));
            },
          });
        })
        .catch((error: unknown) => {
          if (active) onError(asStorageError(error));
        });
      return () => {
        active = false;
        subscription?.unsubscribe();
      };
    },
  };
}
