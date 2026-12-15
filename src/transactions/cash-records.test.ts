import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import { startProfile } from "../accounts/accounts";
import { createDatabase } from "../data/database";
import { createLocalRepository } from "../data/repository";
import {
  cashImpact,
  commitCash,
  isDailyTransaction,
  transactionInput,
  transferAmounts,
  type CashDraft,
} from "./cash-records";
import { commitCategory } from "./categories";

const today = "2026-12-15";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

async function setup() {
  const indexedDB = new IDBFactory();
  const connect = () => {
    const db = createDatabase("daily-test", { indexedDB, IDBKeyRange });
    databases.push(db);
    return { db, repo: createLocalRepository(db) };
  };
  const { db, repo } = connect();
  const { repo: other } = connect();
  await startProfile(
    repo,
    crypto.randomUUID(),
    { name: "Tunai", openingDate: today, openingBalance: "1000000" },
    today,
  );
  const [account] = await repo.list("accounts");
  const category = (await repo.list("categories")).find(
    ({ name }) => name === "Belanja",
  );
  if (!account || !category)
    throw new Error("Fixture needs an account and expense category");
  const draft: CashDraft = {
    kind: "expense",
    accountId: account.id,
    categoryId: category.id,
    date: today,
    amount: "100000",
    title: "Pembelian uji",
    notes: "",
  };
  return { db, repo, other, account, category, draft };
}

it("rejects zero, invalid dates and mismatched categories at the write boundary", async () => {
  const { repo, draft } = await setup();
  for (const [override, field] of [
    [{ amount: "0" }, "amount"],
    [{ title: "  " }, "title"],
    [{ date: "2026-12-14" }, "date"],
    [{ date: "2026-12-16" }, "date"],
    [{ kind: "income" as const }, "categoryId"],
  ] as const) {
    await expect(
      commitCash(
        repo,
        crypto.randomUUID(),
        {
          kind: "create",
          id: crypto.randomUUID(),
          draft: { ...draft, ...override },
        },
        today,
      ),
    ).rejects.toMatchObject({ field });
  }
  expect(await repo.list("transactions")).toEqual([]);
});

it("rejects fractional amounts and fees at the write boundary but accepts a zero fee", async () => {
  const { repo, draft } = await setup();
  expect(transferAmounts("1000", "")).toEqual({
    amount: 1000,
    fee: 0,
    debit: 1000,
  });
  expect(transferAmounts("1000", "0")).toEqual({
    amount: 1000,
    fee: 0,
    debit: 1000,
  });
  for (const [amount, fee, field] of [
    ["12.50", "", "amount"],
    ["0", "", "amount"],
    ["-1", "", "amount"],
    ["1000", "12.50", "fee"],
    ["1000", "1.000,50", "fee"],
    ["1000", "-1", "fee"],
  ] as const) {
    let thrown: unknown;
    try {
      transferAmounts(amount, fee);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ field });
    if (field !== "amount") continue;
    await expect(
      commitCash(
        repo,
        crypto.randomUUID(),
        {
          kind: "create",
          id: crypto.randomUUID(),
          draft: { ...draft, amount, fee },
        },
        today,
      ),
    ).rejects.toMatchObject({ field });
  }
  expect(await repo.list("transactions")).toEqual([]);
});

it("keeps archived references and rejects using the same category in a new transaction", async () => {
  const { repo, other, draft, category } = await setup();
  const id = crypto.randomUUID();
  await commitCash(
    repo,
    crypto.randomUUID(),
    { kind: "create", id, draft },
    today,
  );
  await commitCategory(other, crypto.randomUUID(), {
    kind: "archive",
    id: category.id,
    revision: category.revision,
  });
  await expect(
    commitCash(
      repo,
      crypto.randomUUID(),
      { kind: "create", id: crypto.randomUUID(), draft },
      today,
    ),
  ).rejects.toMatchObject({ field: "categoryId" });
  expect(await repo.get("transactions", id)).toMatchObject({
    categoryId: category.id,
  });
  expect(await repo.get("categories", category.id)).toMatchObject({
    name: "Belanja",
  });
});

it("normalizes names per kind within one write and protects the system category", async () => {
  const { repo, other } = await setup();
  const requests = await Promise.allSettled([
    commitCategory(repo, crypto.randomUUID(), {
      kind: "create",
      categoryKind: "expense",
      name: "  Material  Uji",
    }),
    commitCategory(other, crypto.randomUUID(), {
      kind: "create",
      categoryKind: "expense",
      name: "material uji ",
    }),
  ]);
  expect(requests.filter(({ status }) => status === "fulfilled")).toHaveLength(
    1,
  );
  expect(requests).toContainEqual(
    expect.objectContaining({
      status: "rejected",
      reason: expect.objectContaining({ code: "category-duplicate" }),
    }),
  );
  await expect(
    commitCategory(repo, crypto.randomUUID(), {
      kind: "create",
      categoryKind: "income",
      name: "Material Uji",
    }),
  ).resolves.toBe("committed");
  const system = (await repo.list("categories")).find(
    ({ systemKey }) => systemKey === "admin_fee",
  );
  if (!system) throw new Error("Fixture needs the admin fee category");
  await expect(
    commitCategory(repo, crypto.randomUUID(), {
      kind: "rename",
      id: system.id,
      revision: system.revision,
      name: "Lain",
    }),
  ).rejects.toMatchObject({ code: "category-system" });
});

it("rejects a stale correction and rechecks the approved deletion impact", async () => {
  const { repo, other, draft } = await setup();
  const id = crypto.randomUUID();
  await commitCash(
    repo,
    crypto.randomUUID(),
    { kind: "create", id, draft },
    today,
  );
  const row = await repo.get("transactions", id);
  if (!row || !isDailyTransaction(row))
    throw new Error("Fixture needs a daily transaction");
  const accounts = await repo.list("accounts");
  const categories = await repo.list("categories");
  const update = { ...draft, amount: "150000" };
  const approved = cashImpact(
    accounts,
    [row],
    today,
    row,
    transactionInput(id, update, accounts, categories, today, row),
  );
  const edit = {
    kind: "update",
    id,
    revision: row.revision,
    draft: update,
    approved,
  } as const;
  await commitCash(other, crypto.randomUUID(), edit, today);
  await expect(
    commitCash(repo, crypto.randomUUID(), edit, today),
  ).rejects.toMatchObject({ code: "stale" });
  const current = await repo.get("transactions", id);
  if (!current || !isDailyTransaction(current))
    throw new Error("Fixture needs a revised transaction");
  const deletePreview = cashImpact(accounts, [current], today, current);
  await commitCash(
    other,
    crypto.randomUUID(),
    { kind: "create", id: crypto.randomUUID(), draft },
    today,
  );
  await expect(
    commitCash(
      repo,
      crypto.randomUUID(),
      {
        kind: "delete",
        id,
        revision: current.revision,
        approved: deletePreview,
      },
      today,
    ),
  ).rejects.toMatchObject({ code: "balance-changed" });
  expect(await repo.get("transactions", id)).toMatchObject({
    revision: 2,
    amount: 150000,
  });
});
