// @vitest-environment node
import "fake-indexeddb/auto";
import Dexie from "dexie";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { expect, it, vi } from "vitest";
import { readProfile } from "../accounts/accounts";
import { historyEntries } from "../history/history";
import { actualBalances, periodCashFlow } from "../domain/cash-flow";
import {
  createDatabase,
  schemaV1,
  schemaV2,
  schemaV3,
  schemaV4,
} from "./database";
import fixture from "./fixtures/backup-v1.json";
import { createLocalRepository } from "./repository";

const id = (n: number) =>
  `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const meta = {
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  revision: 1,
};
const account = fixture.data.accounts[0]!;
const transaction = {
  ...meta,
  id: id(1),
  kind: "income",
  accountId: account.id,
  categoryId: id(2),
  destinationId: null,
  liabilityId: null,
  gold: null,
  amount: 5000,
  fee: 0,
  date: "2026-12-01",
  title: "Uji",
  notes: null,
};
const liability = {
  ...meta,
  id: id(3),
  kind: "paylater",
  origin: "existing",
  party: "Uji",
  title: "Uji",
  recordedDate: "2026-12-01",
  totalDue: 10000,
  term: 1,
  firstDueDate: null,
};

it("upgrades real v1 data, preserves identities and balances, and reopens", async () => {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const old = new Dexie("migration", options);
  old.version(1).stores(schemaV1);
  await old.open();
  await old.table("accounts").add(account);
  await old.table("settings").add(fixture.data.settings[0]);
  await old.table("transactions").add(transaction);
  await old.table("liabilities").add(liability);
  old.close();
  const db = createDatabase("migration", options);
  const repo = createLocalRepository(db);
  await repo.open();
  const profile = await readProfile(repo, "2026-12-16");
  expect(profile.accounts).toEqual([account]);
  expect(profile.transactions).toEqual([transaction]);
  expect(profile.liabilities).toEqual([liability]);
  expect(profile.settings?.schemaVersion).toBe(1);
  expect(profile.balances.total).toBe(account.openingBalance + 5000);
  expect(profile.goldOpenings).toEqual([]);
  expect(db.backendDB().version).toBe(40);
  expect(db.table("transactions").schema.idxByName["gold.brand"]).toBeDefined();
  db.close();
  const reopened = createDatabase("migration", options);
  expect(
    await readProfile(createLocalRepository(reopened), "2026-12-16"),
  ).toEqual(profile);
  reopened.close();
});

it("rolls back a failed v1 to v2 upgrade and permits recovery without reset", async () => {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const old = new Dexie("failed-migration", options);
  old.version(1).stores(schemaV1);
  await old.open();
  await old.table("accounts").add(account);
  old.close();
  const failed = new Dexie("failed-migration", options);
  failed.version(1).stores(schemaV1);
  failed
    .version(2)
    .stores(schemaV2)
    .upgrade(async (tx) => {
      await tx.table("accounts").update(account.id, { openingBalance: 0 });
      throw new DOMException("Migrasi sintetis gagal", "UpgradeError");
    });
  await expect(createLocalRepository(failed).open()).rejects.toMatchObject({
    code: "upgrade",
  });
  const inspect = new Dexie("failed-migration", options);
  inspect.version(1).stores(schemaV1);
  await inspect.open();
  expect(inspect.backendDB().version).toBe(10);
  expect(inspect.backendDB().objectStoreNames.contains("goldOpenings")).toBe(
    false,
  );
  expect(await inspect.table("accounts").toArray()).toEqual([account]);
  inspect.close();
  const recovered = createDatabase("failed-migration", options);
  await recovered.open();
  expect(await recovered.table("accounts").toArray()).toEqual([account]);
  recovered.close();
});

it("observes unique gold openings across connections and records correct cash signs", async () => {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const db = createDatabase("gold-observe", options);
  const other = createDatabase("gold-observe", options);
  const repo = createLocalRepository(db);
  const writer = createLocalRepository(other);
  const onRows = vi.fn();
  const onError = vi.fn();
  const stop = repo.observe("goldOpenings", onRows, onError);
  try {
    await vi.waitFor(() => expect(onRows).toHaveBeenCalledWith([]));
    const opening = {
      id: id(4),
      brand: "ANTAM",
      weightUnits: 10000,
      openingCost: null,
    };
    await writer.commit(id(5), [
      { kind: "create", store: "goldOpenings", value: opening },
    ]);
    await vi.waitFor(() =>
      expect(onRows).toHaveBeenLastCalledWith([
        expect.objectContaining(opening),
      ]),
    );
    await expect(
      writer.commit(id(6), [
        {
          kind: "create",
          store: "goldOpenings",
          value: { ...opening, id: id(7) },
        },
      ]),
    ).rejects.toMatchObject({ code: "duplicate" });
    expect(onError).not.toHaveBeenCalled();
    const gold = { brand: "ANTAM", weightUnits: 10000, pricePerGram: 10000 };
    const base = {
      ...transaction,
      categoryId: null,
      amount: 10000,
      fee: 0 as const,
      gold,
    };
    const buy = { ...base, kind: "gold_buy" as const };
    const sell = { ...base, id: id(8), kind: "gold_sell" as const };
    await writer.commit(id(9), [
      { kind: "create", store: "transactions", value: buy },
      { kind: "create", store: "transactions", value: sell },
    ]);
    const rows = await repo.list("transactions");
    const accountRows = await new Promise<number>((resolve, reject) => {
      const unsubscribe = repo.observeSnapshot(
        ["transactions"],
        (read) => read.accountTransactions(account.id),
        (found) => {
          unsubscribe();
          resolve(found.length);
        },
        reject,
      );
    });
    expect(accountRows).toBe(2);
    expect(actualBalances([account], rows, "2026-12-16").total).toBe(
      account.openingBalance,
    );
    expect(
      historyEntries(rows, []).map((row) => [row.kind, row.amount]),
    ).toEqual(
      expect.arrayContaining([
        ["gold_buy", -10000],
        ["gold_sell", 10000],
      ]),
    );
    expect(
      periodCashFlow(rows, { start: "2026-12-01", end: "2026-12-31" }),
    ).toMatchObject({
      investmentIn: 10000,
      investmentOut: 10000,
      income: 0,
      expense: 0,
    });
  } finally {
    stop();
    db.close();
    other.close();
  }
});

it("upgrades v2 private data to v3 with an empty public price cache and reopens", async () => {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const opening = {
    ...meta,
    id: id(9),
    brand: "ANTAM",
    weightUnits: 10_000,
    openingCost: null,
  };
  const old = new Dexie("migration-v2-v3", options);
  old.version(1).stores(schemaV1);
  old.version(2).stores(schemaV2);
  await old.open();
  await old.table("accounts").add(account);
  await old.table("settings").add(fixture.data.settings[0]);
  await old.table("transactions").add(transaction);
  await old.table("liabilities").add(liability);
  await old.table("goldOpenings").add(opening);
  old.close();

  const db = createDatabase("migration-v2-v3", options);
  const repo = createLocalRepository(db);
  await repo.open();
  const profile = await readProfile(repo, "2026-12-16");
  expect(profile.accounts).toEqual([account]);
  expect(profile.transactions).toEqual([transaction]);
  expect(profile.liabilities).toEqual([liability]);
  expect(profile.goldOpenings).toEqual([opening]);
  expect(profile.settings?.schemaVersion).toBe(1);
  expect(profile.balances.total).toBe(account.openingBalance + 5000);
  expect(profile).not.toHaveProperty("goldPriceCache");
  expect(db.backendDB().version).toBe(40);
  expect(db.backendDB().objectStoreNames.contains("goldPriceCache")).toBe(true);
  expect(await db.table("goldPriceCache").count()).toBe(0);
  db.close();

  const reopened = createDatabase("migration-v2-v3", options);
  expect(
    await readProfile(createLocalRepository(reopened), "2026-12-16"),
  ).toEqual(profile);
  reopened.close();
});

it("rolls back a failed v2 to v3 upgrade and permits recovery without reset", async () => {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const old = new Dexie("failed-v2-v3", options);
  old.version(1).stores(schemaV1);
  old.version(2).stores(schemaV2);
  await old.open();
  await old.table("accounts").add(account);
  old.close();

  const failed = new Dexie("failed-v2-v3", options);
  failed.version(1).stores(schemaV1);
  failed.version(2).stores(schemaV2);
  failed
    .version(3)
    .stores(schemaV3)
    .upgrade(async (tx) => {
      await tx.table("accounts").update(account.id, { openingBalance: 0 });
      throw new DOMException("Migrasi v3 sintetis gagal", "UpgradeError");
    });
  await expect(createLocalRepository(failed).open()).rejects.toMatchObject({
    code: "upgrade",
  });

  const inspect = new Dexie("failed-v2-v3", options);
  inspect.version(1).stores(schemaV1);
  inspect.version(2).stores(schemaV2);
  await inspect.open();
  expect(inspect.backendDB().version).toBe(20);
  expect(inspect.backendDB().objectStoreNames.contains("goldPriceCache")).toBe(
    false,
  );
  expect(await inspect.table("accounts").toArray()).toEqual([account]);
  inspect.close();

  const recovered = createDatabase("failed-v2-v3", options);
  await recovered.open();
  expect(await recovered.table("accounts").toArray()).toEqual([account]);
  expect(
    recovered.backendDB().objectStoreNames.contains("goldPriceCache"),
  ).toBe(true);
  recovered.close();
});

it("upgrades v3 private data and public cache to v4 with an empty manual price store", async () => {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const cached = {
    brand: "ANTAM",
    source: "fixture",
    publishedDate: "2026-12-16",
    sellPerGram: 2_500_000,
    buybackPerGram: 2_200_000,
    fetchedAt: "2026-12-16T03:00:00.000Z",
    generatedAt: "2026-12-16T03:00:00.000Z",
  };
  const old = new Dexie("migration-v3-v4", options);
  old.version(1).stores(schemaV1);
  old.version(2).stores(schemaV2);
  old.version(3).stores(schemaV3);
  await old.open();
  await old.table("accounts").add(account);
  await old.table("settings").add(fixture.data.settings[0]);
  await old.table("goldPriceCache").add(cached);
  old.close();

  const db = createDatabase("migration-v3-v4", options);
  const repo = createLocalRepository(db);
  await repo.open();
  const profile = await readProfile(repo, "2026-12-16");
  expect(profile.accounts).toEqual([account]);
  expect(profile.goldOpenings).toEqual([]);
  expect(profile.goldManualPrices).toEqual([]);
  expect(profile).not.toHaveProperty("goldPriceCache");
  expect(db.backendDB().version).toBe(40);
  expect(db.backendDB().objectStoreNames.contains("goldManualPrices")).toBe(
    true,
  );
  expect(await db.table("goldManualPrices").count()).toBe(0);
  expect(await db.table("goldPriceCache").toArray()).toEqual([cached]);
  db.close();

  const reopened = createDatabase("migration-v3-v4", options);
  expect(
    await readProfile(createLocalRepository(reopened), "2026-12-16"),
  ).toEqual(profile);
  reopened.close();
});

it("rolls back a failed v3 to v4 upgrade and permits recovery without reset", async () => {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const cached = {
    brand: "ANTAM",
    source: "fixture",
    publishedDate: "2026-12-16",
    sellPerGram: 2_500_000,
    buybackPerGram: 2_200_000,
    fetchedAt: "2026-12-16T03:00:00.000Z",
    generatedAt: "2026-12-16T03:00:00.000Z",
  };
  const old = new Dexie("failed-v3-v4", options);
  old.version(1).stores(schemaV1);
  old.version(2).stores(schemaV2);
  old.version(3).stores(schemaV3);
  await old.open();
  await old.table("accounts").add(account);
  await old.table("goldPriceCache").add(cached);
  old.close();

  const failed = new Dexie("failed-v3-v4", options);
  failed.version(1).stores(schemaV1);
  failed.version(2).stores(schemaV2);
  failed.version(3).stores(schemaV3);
  failed
    .version(4)
    .stores(schemaV4)
    .upgrade(async (tx) => {
      await tx.table("accounts").update(account.id, { openingBalance: 0 });
      throw new DOMException("Migrasi v4 sintetis gagal", "UpgradeError");
    });
  await expect(createLocalRepository(failed).open()).rejects.toMatchObject({
    code: "upgrade",
  });

  const inspect = new Dexie("failed-v3-v4", options);
  inspect.version(1).stores(schemaV1);
  inspect.version(2).stores(schemaV2);
  inspect.version(3).stores(schemaV3);
  await inspect.open();
  expect(inspect.backendDB().version).toBe(30);
  expect(
    inspect.backendDB().objectStoreNames.contains("goldManualPrices"),
  ).toBe(false);
  expect(await inspect.table("accounts").toArray()).toEqual([account]);
  expect(await inspect.table("goldPriceCache").toArray()).toEqual([cached]);
  inspect.close();

  const recovered = createDatabase("failed-v3-v4", options);
  await recovered.open();
  expect(await recovered.table("accounts").toArray()).toEqual([account]);
  expect(await recovered.table("goldPriceCache").toArray()).toEqual([cached]);
  expect(
    recovered.backendDB().objectStoreNames.contains("goldManualPrices"),
  ).toBe(true);
  recovered.close();
});
