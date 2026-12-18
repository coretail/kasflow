import Dexie, { type DexieOptions } from "dexie";
import type { StoreName } from "./schema";

export const schemaV1 = {
  accounts: "id, archivedAt",
  categories: "id, kind, systemKey",
  transactions:
    "id, kind, accountId, destinationId, categoryId, date, liabilityId",
  liabilities: "id, kind, origin",
  installments: "id, liabilityId, dueDate, &[liabilityId+sequence]",
  payments: "id, liabilityId, &transactionId",
  settings: "id, &scope",
  operations: "id",
} satisfies Record<Exclude<StoreName, "goldOpenings"> | "operations", string>;

export const schemaV2 = {
  ...schemaV1,
  transactions: `${schemaV1.transactions}, gold.brand`,
  goldOpenings: "id, &brand",
} satisfies Record<StoreName | "operations", string>;

export const schemaV3 = {
  ...schemaV2,
  goldPriceCache: "[brand+publishedDate], brand, publishedDate",
} satisfies Record<StoreName | "operations" | "goldPriceCache", string>;

export function createDatabase(name = "kasflow", options?: DexieOptions) {
  const db = new Dexie(name, options);
  db.version(1).stores(schemaV1);
  db.version(2).stores(schemaV2);
  db.version(3).stores(schemaV3);
  return db;
}
