import { z } from "zod";
import { todayInJakarta } from "../domain/calendar";
import { entitySchemas, type Entity, type StoreName } from "./schema";
import { StorageError } from "./storage-error";

const STORE_NAMES = [
  "goldOpenings",
  "goldManualPrices",
  "accounts",
  "categories",
  "transactions",
  "liabilities",
  "installments",
  "payments",
  "settings",
] as const satisfies readonly StoreName[];

const LEGACY_OPTIONAL_STORES = new Set<StoreName>([
  "goldOpenings",
  "goldManualPrices",
]);

const rootSchema = z.strictObject({
  app: z.literal("KasFlow"),
  schemaVersion: z.literal(1),
  exportedAt: z.iso.datetime(),
  data: z.record(z.string(), z.unknown()),
});

type NormalizedData = { [S in StoreName]: Entity<S>[] };

export interface NormalizedLegacyBackup {
  backup: {
    app: "KasFlow";
    schemaVersion: 1;
    exportedAt: string;
    data: NormalizedData;
  };
  legacy: boolean;
}

function invalid(): never {
  throw new StorageError("invalid");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Normalizes supported legacy backups without guessing invalid data:
 * missing optional gold stores become empty lists, legacy gold opening rows
 * without `openingCost` receive `null`, and present but malformed fields are
 * rejected. The public price cache is never part of private backup data.
 */
export function normalizeLegacyBackup(
  input: unknown,
  { today = todayInJakarta(new Date()) }: { today?: string } = {},
): NormalizedLegacyBackup {
  const root = rootSchema.safeParse(input);
  if (!root.success) invalid();
  const { app, schemaVersion, exportedAt, data } = root.data;

  for (const key of Object.keys(data)) {
    if (!STORE_NAMES.includes(key as StoreName)) invalid();
  }

  const normalized = {} as NormalizedData;
  let legacy = false;

  for (const store of STORE_NAMES) {
    const present = Object.prototype.hasOwnProperty.call(data, store);
    if (!present) {
      if (!LEGACY_OPTIONAL_STORES.has(store)) invalid();
      legacy = true;
      (normalized as Record<StoreName, unknown[]>)[store] = [];
      continue;
    }
    const rows = data[store];
    if (!Array.isArray(rows)) invalid();

    const parsedRows: unknown[] = [];
    const seenBrands = new Set<string>();
    for (const row of rows) {
      let candidate = row;
      if (store === "goldOpenings") {
        if (!isRecord(candidate)) invalid();
        if (!Object.prototype.hasOwnProperty.call(candidate, "openingCost")) {
          candidate = { ...candidate, openingCost: null };
          legacy = true;
        }
      }
      const parsed = entitySchemas[store].safeParse(candidate);
      if (!parsed.success) invalid();
      if (
        (store === "goldOpenings" || store === "goldManualPrices") &&
        "brand" in parsed.data
      ) {
        const brand = parsed.data.brand;
        if (seenBrands.has(brand)) invalid();
        seenBrands.add(brand);
      }
      if (
        store === "goldManualPrices" &&
        "publishedDate" in parsed.data &&
        parsed.data.publishedDate > today
      ) {
        invalid();
      }
      parsedRows.push(parsed.data);
    }
    (normalized as Record<StoreName, unknown[]>)[store] = parsedRows;
  }

  return {
    backup: { app, schemaVersion, exportedAt, data: normalized },
    legacy,
  };
}
