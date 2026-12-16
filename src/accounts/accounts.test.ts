import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import { createDatabase } from "../data/database";
import {
  createLocalRepository,
  type LocalRepository,
} from "../data/repository";
import {
  addAccount,
  archiveAccount,
  correctAccount,
  parseAccountDraft,
  previewCorrection,
  readProfile,
  startProfile,
} from "./accounts";

const today = "2026-12-15";
const now = new Date(`${today}T03:00:00Z`);
const initial = {
  name: "Tunai",
  openingDate: "2026-12-01",
  openingBalance: "0",
};
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function setup() {
  const indexedDB = new IDBFactory();
  function connect() {
    const db = createDatabase("test-onboarding", { indexedDB, IDBKeyRange });
    databases.push(db);
    return db;
  }
  const db = connect();
  return {
    db,
    first: createLocalRepository(db),
    second: createLocalRepository(connect()),
  };
}

async function createProfile(repo: LocalRepository) {
  await startProfile(repo, crypto.randomUUID(), initial, today);
  const [account] = await repo.list("accounts");
  if (!account) throw new Error("Test requires an account");
  return account;
}

it("creates a new profile with the existing contract version and no gold openings", async () => {
  const { first } = setup();
  await createProfile(first);
  const profile = await readProfile(first, today);
  expect(profile.settings?.schemaVersion).toBe(1);
  expect(profile.goldOpenings).toEqual([]);
  expect(profile.balances.total).toBe(0);
});

it("accepts zero and negative opening balances but rejects fractions and overflow", () => {
  const base = { name: "Tunai", openingDate: today };
  expect(
    parseAccountDraft({ ...base, openingBalance: "0" }, today),
  ).toMatchObject({ openingBalance: 0 });
  expect(
    parseAccountDraft({ ...base, openingBalance: "-12.500" }, today),
  ).toMatchObject({ openingBalance: -12_500 });
  for (const openingBalance of [
    "12.50",
    "12,50",
    "1.000,50",
    "9007199254740992",
  ]) {
    let thrown: unknown;
    try {
      parseAccountDraft({ ...base, openingBalance }, today);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ field: "openingBalance" });
  }
});

it("previews and commits a correction at the safe bound regardless of read order", async () => {
  const { first } = setup();
  await startProfile(
    first,
    crypto.randomUUID(),
    { ...initial, openingBalance: String(Number.MAX_SAFE_INTEGER) },
    today,
  );
  const [account] = await first.list("accounts");
  const incomeCategory = (await first.list("categories")).find(
    ({ name }) => name === "Gaji",
  );
  const expenseCategory = (await first.list("categories")).find(
    ({ name }) => name === "Belanja",
  );
  if (!account || !incomeCategory || !expenseCategory)
    throw new Error("Test requires an account and both categories");
  const incomeId = "00000000-0000-4000-8000-000000000001";
  const expenseId = "00000000-0000-4000-8000-000000000002";
  const base = {
    accountId: account.id,
    destinationId: null,
    liabilityId: null,
    gold: null,
    fee: 0 as const,
    amount: 1,
    date: today,
    notes: null,
  };
  await first.commit(crypto.randomUUID(), [
    {
      kind: "create",
      store: "transactions",
      value: {
        ...base,
        id: expenseId,
        kind: "expense",
        categoryId: expenseCategory.id,
        title: "Pengeluaran batas koreksi",
      },
    },
    {
      kind: "create",
      store: "transactions",
      value: {
        ...base,
        id: incomeId,
        kind: "income",
        categoryId: incomeCategory.id,
        title: "Pemasukan batas koreksi",
      },
    },
  ]);
  const related = await first.list("transactions");
  expect(related.map(({ id }) => id)).toEqual([incomeId, expenseId]);
  const draft = { ...initial, openingBalance: String(Number.MAX_SAFE_INTEGER) };
  const preview = previewCorrection(
    account,
    related,
    draft,
    today,
    initial.openingDate,
  );
  expect(preview).toMatchObject({
    before: Number.MAX_SAFE_INTEGER,
    after: Number.MAX_SAFE_INTEGER,
  });
  await expect(
    correctAccount(first, crypto.randomUUID(), account, draft, preview, today),
  ).resolves.toBe("committed");
  const corrected = await first.get("accounts", account.id);
  if (!corrected) throw new Error("Test requires the corrected account");
  await expect(
    archiveAccount(first, crypto.randomUUID(), corrected, now),
  ).rejects.toMatchObject({ code: "nonzero-balance" });
});

it("initializes once even when two tabs start together and the winning request is retried", async () => {
  const { first, second } = setup();
  const operation = crypto.randomUUID();
  const otherOperation = crypto.randomUUID();
  const otherDraft = { ...initial, name: "Lain" };
  const attempts = await Promise.allSettled([
    startProfile(first, operation, initial, today),
    startProfile(second, otherOperation, otherDraft, today),
  ]);
  expect(
    attempts.filter((attempt) => attempt.status === "fulfilled"),
  ).toHaveLength(1);
  const [account] = await second.list("accounts");
  if (!account) throw new Error("Test requires an account");
  if (account.name === "Tunai") {
    await expect(startProfile(first, operation, initial, today)).resolves.toBe(
      "already-committed",
    );
  } else {
    await expect(
      startProfile(second, otherOperation, otherDraft, today),
    ).resolves.toBe("already-committed");
  }
  expect(await second.list("settings")).toHaveLength(1);
  expect(await second.list("accounts")).toHaveLength(1);
  expect(await second.list("categories")).toHaveLength(15);
  expect(
    (await second.list("categories")).filter(
      ({ systemKey }) => systemKey === "admin_fee",
    ),
  ).toMatchObject([{ name: "Biaya admin", kind: "expense" }]);
});

it("rolls back settings and the first account if seeding categories fails", async () => {
  const { first, db } = setup();
  const fail = () => {
    throw new DOMException("Kuota uji", "QuotaExceededError");
  };
  db.table("categories").hook("creating", fail);
  const operation = crypto.randomUUID();
  await expect(
    startProfile(first, operation, initial, today),
  ).rejects.toMatchObject({ code: "quota" });
  expect(await first.list("settings")).toEqual([]);
  expect(await first.list("accounts")).toEqual([]);
  db.table("categories").hook("creating").unsubscribe(fail);
  expect(await startProfile(first, operation, initial, today)).toBe(
    "committed",
  );
  expect(await first.list("categories")).toHaveLength(15);
});

it("rejects dates before the profile starts and projected aggregate overflow", async () => {
  const { first } = setup();
  await startProfile(
    first,
    crypto.randomUUID(),
    { ...initial, openingBalance: String(Number.MAX_SAFE_INTEGER) },
    today,
  );
  await expect(
    addAccount(
      first,
      crypto.randomUUID(),
      { ...initial, openingBalance: "1" },
      today,
    ),
  ).rejects.toMatchObject({ field: "openingBalance" });
  await expect(
    addAccount(
      first,
      crypto.randomUUID(),
      { ...initial, openingDate: "2026-11-30" },
      today,
    ),
  ).rejects.toMatchObject({ field: "openingDate" });
  expect(await first.list("accounts")).toHaveLength(1);
});

it("rechecks a transfer received from another tab before archiving or confirming a correction", async () => {
  const { first, second } = setup();
  const target = await createProfile(first);
  await addAccount(
    first,
    crypto.randomUUID(),
    { ...initial, name: "Asal", openingBalance: "10000" },
    today,
  );
  const source = (await first.list("accounts")).find(
    (account) => account.id !== target.id,
  );
  if (!source) throw new Error("Test requires a transfer source");
  const draft = { ...initial, openingBalance: "5000" };
  const preview = previewCorrection(
    target,
    [],
    draft,
    today,
    initial.openingDate,
  );
  const transactionId = crypto.randomUUID();
  await second.commit(crypto.randomUUID(), [
    {
      kind: "create",
      store: "transactions",
      value: {
        id: transactionId,
        kind: "transfer",
        amount: 10000,
        fee: 0,
        date: today,
        title: "Transfer sintetis",
        notes: null,
        gold: null,
        accountId: source.id,
        destinationId: target.id,
        categoryId: null,
        liabilityId: null,
      },
    },
  ]);
  await expect(
    archiveAccount(first, crypto.randomUUID(), target, now),
  ).rejects.toMatchObject({ code: "nonzero-balance" });
  await expect(
    correctAccount(first, crypto.randomUUID(), target, draft, preview, today),
  ).rejects.toMatchObject({ code: "balance-changed" });
  const [transfer] = await second.list("transactions");
  if (!transfer) throw new Error("Test requires a saved transfer");
  const postTransfer = previewCorrection(
    target,
    [transfer],
    draft,
    today,
    initial.openingDate,
  );
  await expect(
    correctAccount(
      first,
      crypto.randomUUID(),
      target,
      { ...draft, openingDate: today },
      postTransfer,
      today,
    ),
  ).rejects.toMatchObject({ code: "opening-date-locked" });
  await expect(
    archiveAccount(first, crypto.randomUUID(), source, now),
  ).resolves.toBe("committed");
  expect(await first.get("accounts", source.id)).toMatchObject({
    archivedAt: now.toISOString(),
  });
  expect(await first.get("accounts", target.id)).toMatchObject({
    archivedAt: null,
    revision: 1,
  });
  expect(await first.get("transactions", transactionId)).toBeDefined();
});
