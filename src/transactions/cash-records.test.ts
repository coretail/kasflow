import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import { readProfile, startProfile } from "../accounts/accounts";
import { createDatabase } from "../data/database";
import { actualBalances } from "../domain/cash-flow";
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

async function setup(openingBalance = "1000000") {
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
    { name: "Tunai", openingDate: today, openingBalance },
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
  return { db, repo, other, connect, account, category, draft };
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

it("keeps same-day postings readable at both safe bounds after the database reopens", async () => {
  const lowId = "00000000-0000-4000-8000-000000000001";
  const highId = "00000000-0000-4000-8000-000000000002";

  // Income carries the smaller UUID, so IndexedDB reads it before the
  // expense created earlier. Validation saw expense-then-income; reopening
  // must still produce the same final balance instead of overflowing.
  const atMax = await setup(String(Number.MAX_SAFE_INTEGER));
  const incomeCategoryMax = (await atMax.repo.list("categories")).find(
    ({ name }) => name === "Gaji",
  );
  if (!incomeCategoryMax) throw new Error("Fixture needs an income category");
  await commitCash(
    atMax.repo,
    crypto.randomUUID(),
    {
      kind: "create",
      id: highId,
      draft: { ...atMax.draft, amount: "1", title: "Pengeluaran batas atas" },
    },
    today,
  );
  await commitCash(
    atMax.repo,
    crypto.randomUUID(),
    {
      kind: "create",
      id: lowId,
      draft: {
        ...atMax.draft,
        kind: "income",
        categoryId: incomeCategoryMax.id,
        amount: "1",
        title: "Pemasukan batas atas",
      },
    },
    today,
  );
  await expect(
    commitCash(
      atMax.repo,
      crypto.randomUUID(),
      {
        kind: "create",
        id: crypto.randomUUID(),
        draft: {
          ...atMax.draft,
          kind: "income",
          categoryId: incomeCategoryMax.id,
          amount: "1",
          title: "Pemasukan melewati batas",
        },
      },
      today,
    ),
  ).rejects.toMatchObject({ field: "amount" });
  expect(await atMax.repo.list("transactions")).toHaveLength(2);

  atMax.db.close();
  const reopened = atMax.connect();
  const reopenedRows = await reopened.repo.list("transactions");
  expect(reopenedRows.map(({ id }) => id)).toEqual([lowId, highId]);
  expect(
    actualBalances(await reopened.repo.list("accounts"), reopenedRows, today)
      .total,
  ).toBe(Number.MAX_SAFE_INTEGER);
  await expect(readProfile(reopened.repo)).resolves.toMatchObject({
    settings: expect.objectContaining({ currency: "IDR" }),
  });

  const incomeRow = reopenedRows.find(({ id }) => id === lowId);
  if (!incomeRow || !isDailyTransaction(incomeRow))
    throw new Error("Fixture needs the boundary income");
  await expect(
    commitCash(
      reopened.repo,
      crypto.randomUUID(),
      {
        kind: "update",
        id: lowId,
        revision: incomeRow.revision,
        draft: {
          ...atMax.draft,
          kind: "income",
          categoryId: incomeCategoryMax.id,
          amount: "2",
          title: incomeRow.title,
        },
        approved: [],
      },
      today,
    ),
  ).rejects.toMatchObject({ field: "amount" });
  expect(await reopened.repo.get("transactions", lowId)).toMatchObject({
    amount: 1,
  });
  const accounts = await reopened.repo.list("accounts");
  const deletePreview = cashImpact(accounts, reopenedRows, today, incomeRow);
  await commitCash(
    reopened.repo,
    crypto.randomUUID(),
    {
      kind: "delete",
      id: lowId,
      revision: incomeRow.revision,
      approved: deletePreview,
    },
    today,
  );
  expect(
    actualBalances(accounts, await reopened.repo.list("transactions"), today)
      .total,
  ).toBe(Number.MAX_SAFE_INTEGER - 1);

  // Mirror image at the lower bound: the expense is read first after reopen.
  const atMin = await setup(String(Number.MIN_SAFE_INTEGER));
  const incomeCategoryMin = (await atMin.repo.list("categories")).find(
    ({ name }) => name === "Gaji",
  );
  if (!incomeCategoryMin) throw new Error("Fixture needs an income category");
  await commitCash(
    atMin.repo,
    crypto.randomUUID(),
    {
      kind: "create",
      id: highId,
      draft: {
        ...atMin.draft,
        kind: "income",
        categoryId: incomeCategoryMin.id,
        amount: "1",
        title: "Pemasukan batas bawah",
      },
    },
    today,
  );
  await commitCash(
    atMin.repo,
    crypto.randomUUID(),
    {
      kind: "create",
      id: lowId,
      draft: { ...atMin.draft, amount: "1", title: "Pengeluaran batas bawah" },
    },
    today,
  );
  atMin.db.close();
  const reopenedMin = atMin.connect();
  const minRows = await reopenedMin.repo.list("transactions");
  expect(minRows.map(({ id }) => id)).toEqual([lowId, highId]);
  expect(
    actualBalances(await reopenedMin.repo.list("accounts"), minRows, today)
      .total,
  ).toBe(Number.MIN_SAFE_INTEGER);
});
