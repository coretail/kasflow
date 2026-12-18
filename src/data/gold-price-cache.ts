import { liveQuery, type Dexie } from "dexie";
import { z } from "zod";
import {
  GOLD_PRICE_BRANDS,
  GOLD_PRICE_SCHEMA_VERSION,
  goldPricePointSchema,
  parseGoldPrices,
  retainGoldPriceWindow,
  type GoldPriceContext,
  type GoldPricePoint,
  type GoldPricesFile,
} from "../domain/gold-prices";
import { todayInJakarta } from "../domain/calendar";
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

export interface GoldPriceCacheReadOptions {
  now?: Date;
}

export interface GoldPriceCacheWriteOptions {
  today: string;
  now?: Date;
}

export interface GoldPriceCacheRepository {
  read(options?: GoldPriceCacheReadOptions): Promise<GoldPriceCacheSnapshot>;
  write(
    file: GoldPricesFile,
    options: GoldPriceCacheWriteOptions,
  ): Promise<GoldPriceCacheWrite>;
  observe(
    onValue: (snapshot: GoldPriceCacheSnapshot) => void,
    onError: (error: StorageError) => void,
  ): () => void;
}

export interface GoldPriceCacheRepositoryOptions {
  clock?: () => Date;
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

function rowKey(brand: string, publishedDate: string): string {
  return `${brand}\u0000${publishedDate}`;
}

function comparePoints(a: GoldPricePoint, b: GoldPricePoint): number {
  const brandDifference =
    (BRAND_ORDER.get(a.brand) ?? 0) - (BRAND_ORDER.get(b.brand) ?? 0);
  return brandDifference !== 0
    ? brandDifference
    : a.publishedDate.localeCompare(b.publishedDate);
}

function parseRows(
  rows: readonly unknown[],
  context: GoldPriceContext,
): { valid: CachedGoldPriceRow[]; invalid: CachedGoldPriceRow[] } {
  const valid: CachedGoldPriceRow[] = [];
  const invalid: CachedGoldPriceRow[] = [];
  for (const row of rows) {
    const parsed = cachedGoldPriceSchema.safeParse(row);
    if (!parsed.success) continue;
    try {
      parseGoldPrices(
        {
          schemaVersion: GOLD_PRICE_SCHEMA_VERSION,
          generatedAt: parsed.data.generatedAt,
          prices: [toPoint(parsed.data)],
        },
        context,
      );
      valid.push(parsed.data);
    } catch {
      invalid.push(parsed.data);
    }
  }
  return { valid, invalid };
}

function snapshotFromValidRows(
  rows: readonly CachedGoldPriceRow[],
): GoldPriceCacheSnapshot {
  if (rows.length === 0) return { ...EMPTY_SNAPSHOT, points: [] };
  const generatedAt = rows.reduce(
    (latest, row) =>
      Date.parse(row.generatedAt) > Date.parse(latest)
        ? row.generatedAt
        : latest,
    rows[0]!.generatedAt,
  );
  return {
    points: rows.map(toPoint).sort(comparePoints),
    generatedAt,
  };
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
  { clock = () => new Date() }: GoldPriceCacheRepositoryOptions = {},
): GoldPriceCacheRepository {
  const table = db.table("goldPriceCache");

  async function removeInvalid(rows: readonly CachedGoldPriceRow[]) {
    for (const row of rows) {
      await table.delete([row.brand, row.publishedDate]);
    }
  }

  return {
    read: (options) =>
      cacheCall(async () => {
        const now = options?.now ?? clock();
        const today = todayInJakarta(now);
        await db.open();
        return db.transaction("rw", table, async () => {
          const rows: unknown[] = await table.toArray();
          const { valid, invalid } = parseRows(rows, { today, now });
          if (invalid.length > 0) await removeInvalid(invalid);
          return snapshotFromValidRows(valid);
        });
      }),

    write: async (file, { today, now: optionNow }) => {
      const now = optionNow ?? clock();
      const validated = parseGoldPrices(file, { today, now });
      return cacheCall(async () => {
        await db.open();
        return db.transaction("rw", table, async () => {
          const rows: unknown[] = await table.toArray();
          const { valid: existingRows, invalid } = parseRows(rows, {
            today,
            now,
          });
          if (invalid.length > 0) await removeInvalid(invalid);
          const existingGeneratedAt =
            existingRows.length > 0
              ? existingRows.reduce(
                  (latest, row) =>
                    Date.parse(row.generatedAt) > Date.parse(latest)
                      ? row.generatedAt
                      : latest,
                  existingRows[0]!.generatedAt,
                )
              : null;
          if (
            existingGeneratedAt !== null &&
            Date.parse(validated.generatedAt) < Date.parse(existingGeneratedAt)
          ) {
            return "stale";
          }

          const merged = new Map<string, CachedGoldPriceRow>();
          for (const row of existingRows) {
            merged.set(rowKey(row.brand, row.publishedDate), { ...row });
          }
          const incomingTime = Date.parse(validated.generatedAt);
          for (const point of validated.prices) {
            const key = rowKey(point.brand, point.publishedDate);
            const previous = merged.get(key);
            const replace =
              !previous ||
              incomingTime > Date.parse(previous.generatedAt) ||
              (incomingTime === Date.parse(previous.generatedAt) &&
                Date.parse(point.fetchedAt) >= Date.parse(previous.fetchedAt));
            if (replace) {
              merged.set(key, { ...point, generatedAt: validated.generatedAt });
            }
          }

          const retainedKeys = new Set(
            retainGoldPriceWindow([...merged.values()].map(toPoint), today).map(
              (point) => rowKey(point.brand, point.publishedDate),
            ),
          );
          const nextRows = [...merged.entries()]
            .filter(([key]) => retainedKeys.has(key))
            .map(([, row]) => ({
              ...toPoint(row),
              generatedAt: validated.generatedAt,
            }))
            .sort(comparePoints);

          await table.clear();
          if (nextRows.length > 0) await table.bulkPut(nextRows);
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
              if (!active) return;
              const now = clock();
              const today = todayInJakarta(now);
              const { valid } = parseRows(rows, { today, now });
              onValue(snapshotFromValidRows(valid));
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
