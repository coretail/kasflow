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
} satisfies Record<StoreName | "operations", string>;

export function createDatabase(name = "kasflow", options?: DexieOptions) {
  const db = new Dexie(name, options);
  db.version(1).stores(schemaV1);
  return db;
}
