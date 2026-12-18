// @vitest-environment node
import "fake-indexeddb/auto";
import Dexie from "dexie";
import { z } from "zod";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import {
  addAccount,
  archiveAccount,
  readProfile,
  startProfile,
} from "../accounts/accounts";
import { createDatabase, schemaV1 } from "../data/database";
import { createLocalRepository } from "../data/repository";
import { actualBalances, periodCashFlow } from "../domain/cash-flow";
import { commitGoldCorrection, previewGoldCorrection } from "./corrections";
import {
  createGoldOpening,
  createGoldTransaction,
  goldBalances,
} from "./ledger";

const today = "2026-12-15";
const databases: ReturnType<typeof createDatabase>[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});
async function setup() {
  const indexedDB = new IDBFactory();
  const connect = () => {
    const db = createDatabase("gold-corrections", { indexedDB, IDBKeyRange });
    databases.push(db);
    return createLocalRepository(db);
  };
  const repo = connect();
  await startProfile(
    repo,
    crypto.randomUUID(),
    { name: "Tunai", openingBalance: "2.000.000", openingDate: "2026-12-01" },
    today,
  );
  await addAccount(
    repo,
    crypto.randomUUID(),
    { name: "Bank", openingBalance: "1.000.000", openingDate: "2026-12-01" },
    today,
  );
  const accounts = (await readProfile(repo, today)).accounts;
  const cash = accounts.find((a) => a.name === "Tunai")!.id;
  const bank = accounts.find((a) => a.name === "Bank")!.id;
  return { repo, connect, cash, bank };
}
const buy = (accountId: string) => ({
  kind: "gold_buy" as const,
  brand: "ANTAM",
  weight: "1",
  pricePerGram: "1.000.000",
  date: "2026-12-10",
  accountId,
  notes: "",
});
const sell = (accountId: string) => ({
  ...buy(accountId),
  kind: "gold_sell" as const,
  weight: "0,5",
  date: "2026-12-12",
});
async function snapshot(repo: ReturnType<typeof createLocalRepository>) {
  const p = await readProfile(repo, today);
  return {
    openings: p.goldOpenings,
    transactions: p.transactions,
    accounts: p.accounts,
    startDate: p.settings!.startDate,
  };
}

it("rejects removing a purchase already sold, moving its brand, and backdating a sale", async () => {
  const { repo, cash } = await setup();
  await createGoldTransaction(repo, crypto.randomUUID(), buy(cash), today);
  await createGoldTransaction(repo, crypto.randomUUID(), sell(cash), today);
  const state = await snapshot(repo);
  const purchase = state.transactions.find((row) => row.kind === "gold_buy")!;
  const sale = state.transactions.find((row) => row.kind === "gold_sell")!;
  const remove = {
    target: "transaction" as const,
    action: "delete" as const,
    id: purchase.id,
    revision: purchase.revision,
  };
  const move = {
    target: "transaction" as const,
    action: "update" as const,
    id: purchase.id,
    revision: purchase.revision,
    draft: { ...buy(cash), brand: "UBS" },
  };
  const backdate = {
    target: "transaction" as const,
    action: "update" as const,
    id: sale.id,
    revision: sale.revision,
    draft: { ...sell(cash), date: "2026-12-09" },
  };
  for (const change of [remove, move, backdate]) {
    expect(() => previewGoldCorrection(state, change, today)).toThrow(
      /ANTAM.*2026-12-/,
    );
  }
  expect(await snapshot(repo)).toEqual(state);
});

it("revalidates the full ledger inside the write when a sale arrived after approval", async () => {
  const { repo, connect, cash } = await setup();
  await createGoldTransaction(repo, crypto.randomUUID(), buy(cash), today);
  const before = await snapshot(repo);
  const row = before.transactions[0]!;
  const change = {
    target: "transaction" as const,
    action: "delete" as const,
    id: row.id,
    revision: row.revision,
  };
  const impact = previewGoldCorrection(before, change, today).impact;
  await createGoldTransaction(
    connect(),
    crypto.randomUUID(),
    sell(cash),
    today,
  );
  const latest = await snapshot(repo);
  await expect(
    commitGoldCorrection(repo, crypto.randomUUID(), change, impact, today),
  ).rejects.toMatchObject({
    field: "weight",
    brand: "ANTAM",
    date: "2026-12-12",
  });
  expect(await snapshot(repo)).toEqual(latest);
});

it("rejects reducing or moving an opening below historical sales and detects duplicates", async () => {
  const { repo, cash } = await setup();
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "1.000.000",
  });
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "UBS",
    weight: "1",
    openingCost: "",
  });
  await createGoldTransaction(repo, crypto.randomUUID(), sell(cash), today);
  const state = await snapshot(repo);
  const row = state.openings.find((o) => o.brand === "ANTAM")!;
  const base = {
    target: "opening" as const,
    action: "update" as const,
    id: row.id,
    revision: row.revision,
  };
  expect(() =>
    previewGoldCorrection(
      state,
      { ...base, draft: { brand: "ANTAM", weight: "0,1", openingCost: "" } },
      today,
    ),
  ).toThrow(/ANTAM.*2026-12-12/);
  expect(() =>
    previewGoldCorrection(
      state,
      {
        target: "opening",
        action: "delete",
        id: row.id,
        revision: row.revision,
      },
      today,
    ),
  ).toThrow(/ANTAM.*2026-12-12/);
  expect(() =>
    previewGoldCorrection(
      state,
      { ...base, draft: { brand: "UBS", weight: "1", openingCost: "" } },
      today,
    ),
  ).toThrow(/duplikat/);
  expect(await snapshot(repo)).toEqual(state);
});

it("confirms cross-account and brand impacts, preserves identity, and reconciles after reopen", async () => {
  const { repo, connect, cash, bank } = await setup();
  await createGoldTransaction(repo, crypto.randomUUID(), buy(cash), today);
  const initial = await snapshot(repo);
  const row = initial.transactions[0]!;
  const change = {
    target: "transaction" as const,
    action: "update" as const,
    id: row.id,
    revision: row.revision,
    draft: { ...buy(bank), brand: "UBS", weight: "0,5" },
  };
  const { impact } = previewGoldCorrection(initial, change, today);
  expect(impact.brands).toEqual([
    { brand: "ANTAM", before: 10000, after: 0 },
    { brand: "UBS", before: 0, after: 5000 },
  ]);
  expect(impact.cash).toEqual(
    expect.arrayContaining([
      { accountId: cash, before: 1000000, after: 2000000 },
      { accountId: bank, before: 1000000, after: 500000 },
    ]),
  );
  await commitGoldCorrection(repo, crypto.randomUUID(), change, impact, today);
  const reopened = await snapshot(connect());
  expect(reopened.transactions).toHaveLength(1);
  expect(reopened.transactions[0]).toMatchObject({
    id: row.id,
    createdAt: row.createdAt,
    revision: row.revision + 1,
    accountId: bank,
    gold: { brand: "UBS", weightUnits: 5000 },
  });
  expect(
    goldBalances(reopened.openings, reopened.transactions).byBrand.get("UBS"),
  ).toBe(5000);
  expect(
    actualBalances(reopened.accounts, reopened.transactions, today).byAccount,
  ).toEqual(
    new Map([
      [cash, 2000000],
      [bank, 500000],
    ]),
  );
  expect(
    periodCashFlow(reopened.transactions, {
      start: "2026-12-01",
      end: "2026-12-31",
    }),
  ).toMatchObject({
    investmentOut: 500000,
    investmentIn: 0,
    income: 0,
    expense: 0,
  });
  await expect(
    commitGoldCorrection(repo, crypto.randomUUID(), change, impact, today),
  ).rejects.toMatchObject({ code: "stale" });
  const current = reopened.transactions[0]!;
  const removal = {
    target: "transaction" as const,
    action: "delete" as const,
    id: current.id,
    revision: current.revision,
  };
  await commitGoldCorrection(
    repo,
    crypto.randomUUID(),
    removal,
    previewGoldCorrection(reopened, removal, today).impact,
    today,
  );
  expect((await snapshot(connect())).transactions).toHaveLength(0);
});

it("rejects confirmed impacts changed by another tab and preserves the draft", async () => {
  const { repo, connect, cash } = await setup();
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "",
  });
  const state = await snapshot(repo);
  const row = state.openings[0]!;
  const change = {
    target: "opening" as const,
    action: "update" as const,
    id: row.id,
    revision: row.revision,
    draft: { brand: "ANTAM", weight: "2", openingCost: "500.000" },
  };
  const impact = previewGoldCorrection(state, change, today).impact;
  await createGoldTransaction(connect(), crypto.randomUUID(), buy(cash), today);
  await expect(
    commitGoldCorrection(repo, crypto.randomUUID(), change, impact, today),
  ).rejects.toMatchObject({ code: "balance-changed" });
  expect((await snapshot(repo)).openings[0]).toEqual(row);
  expect(change.draft.weight).toBe("2");
  const latest = await snapshot(repo);
  await commitGoldCorrection(
    repo,
    crypto.randomUUID(),
    change,
    previewGoldCorrection(latest, change, today).impact,
    today,
  );
  expect((await snapshot(repo)).openings[0]).toMatchObject({
    id: row.id,
    createdAt: row.createdAt,
    revision: 2,
    weightUnits: 20000,
    openingCost: 500000,
  });
  const updated = await snapshot(repo);
  const changed = updated.openings[0]!;
  const remove = {
    target: "opening" as const,
    action: "delete" as const,
    id: changed.id,
    revision: changed.revision,
  };
  await commitGoldCorrection(
    repo,
    crypto.randomUUID(),
    remove,
    previewGoldCorrection(updated, remove, today).impact,
    today,
  );
  expect((await snapshot(connect())).openings).toEqual([]);
});

it("allows exactly one simultaneous sale from two connections when only one fits", async () => {
  const { repo, connect, cash } = await setup();
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "0,5",
    openingCost: "",
  });
  const before = await snapshot(repo);
  const results = await Promise.allSettled([
    createGoldTransaction(repo, crypto.randomUUID(), sell(cash), today),
    createGoldTransaction(connect(), crypto.randomUUID(), sell(cash), today),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const failure = results.find((r) => r.status === "rejected");
  expect(failure).toMatchObject({
    reason: { field: "weight", brand: "ANTAM", date: "2026-12-12" },
  });
  const after = await snapshot(connect());
  expect(after.openings).toEqual(before.openings);
  expect(after.transactions).toHaveLength(1);
  expect(goldBalances(after.openings, after.transactions).total).toBe(0);
  expect(
    periodCashFlow(after.transactions, {
      start: "2026-12-01",
      end: "2026-12-31",
    }),
  ).toMatchObject({ investmentIn: 500000, investmentOut: 0 });
});

it("allows negative cash corrections with an explicit impact while rejecting negative gold and weight overflow", async () => {
  const { repo, cash } = await setup();
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    { ...buy(cash), weight: "1", pricePerGram: "2.000.000" },
    today,
  );
  const state = await snapshot(repo);
  const row = state.transactions[0]!;
  const change = {
    target: "transaction" as const,
    action: "update" as const,
    id: row.id,
    revision: row.revision,
    draft: {
      ...buy(cash),
      brand: "UBS",
      weight: "2,2",
      pricePerGram: "2.000.000",
    },
  };
  const { impact } = previewGoldCorrection(state, change, today);
  expect(impact.cash).toEqual([
    { accountId: cash, before: 0, after: -2_400_000 },
  ]);
  expect(impact.brands).toEqual([
    { brand: "ANTAM", before: 10000, after: 0 },
    { brand: "UBS", before: 0, after: 22000 },
  ]);
  expect(impact.totalWeight).toEqual({ before: 10000, after: 22000 });
  expect(() =>
    previewGoldCorrection(
      state,
      {
        ...change,
        draft: { ...change.draft, kind: "gold_sell", weight: "1" },
      },
      today,
    ),
  ).toThrow(/UBS.*tidak cukup/);
  await commitGoldCorrection(repo, crypto.randomUUID(), change, impact, today);
  const updated = await snapshot(repo);
  expect(updated.transactions).toHaveLength(1);
  expect(updated.transactions[0]).toMatchObject({
    id: row.id,
    createdAt: row.createdAt,
    revision: row.revision + 1,
    accountId: cash,
    amount: 4_400_000,
    gold: { brand: "UBS", weightUnits: 22000, pricePerGram: 2_000_000 },
  });
  expect(
    actualBalances(updated.accounts, updated.transactions, today).byAccount.get(
      cash,
    ),
  ).toBe(-2_400_000);

  const overflowRepo = await setup();
  await createGoldOpening(overflowRepo.repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "",
  });
  await createGoldOpening(overflowRepo.repo, crypto.randomUUID(), {
    brand: "Galeri 24",
    weight: "1",
    openingCost: "",
  });
  const overflowState = await snapshot(overflowRepo.repo);
  const opening = overflowState.openings.find(
    (item) => item.brand === "Galeri 24",
  )!;
  expect(() =>
    previewGoldCorrection(
      overflowState,
      {
        target: "opening",
        action: "update",
        id: opening.id,
        revision: opening.revision,
        draft: {
          brand: "UBS",
          weight: "900719925474,0991",
          openingCost: "",
        },
      },
      today,
    ),
  ).toThrow(/Total gram melewati batas aman/);
});

it("preserves upgraded data although the older transaction contract rejects gold", async () => {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const current = createDatabase("gold-downgrade", options);
  databases.push(current);
  const repo = createLocalRepository(current);
  await startProfile(
    repo,
    crypto.randomUUID(),
    { name: "Tunai", openingBalance: "0", openingDate: "2026-12-01" },
    today,
  );
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "",
  });
  const accountId = (await snapshot(repo)).accounts[0]!.id;
  await createGoldTransaction(repo, crypto.randomUUID(), buy(accountId), today);
  const before = await snapshot(repo);
  current.close();
  const old = new Dexie("gold-downgrade", options);
  old.version(1).stores(schemaV1);
  await old.open();
  const oldKinds = z.enum([
    "income",
    "expense",
    "transfer",
    "loan_in",
    "repayment",
  ]);
  const oldRows = await old.table<{ kind: string }>("transactions").toArray();
  expect(oldRows).toHaveLength(1);
  expect(oldKinds.safeParse(oldRows[0]?.kind).success).toBe(false);
  old.close();
  const reopened = createDatabase("gold-downgrade", options);
  databases.push(reopened);
  expect(await snapshot(createLocalRepository(reopened))).toEqual(before);
});

it("rejects corrections, deletions, and new transactions for archived accounts", async () => {
  const { repo, cash, bank } = await setup();
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    { ...buy(bank), weight: "0,5", pricePerGram: "2.000.000" },
    today,
  );
  const accounts = (await snapshot(repo)).accounts;
  const bankAccount = accounts.find((account) => account.id === bank)!;
  await archiveAccount(
    repo,
    crypto.randomUUID(),
    bankAccount,
    new Date("2026-12-15T03:00:00.000Z"),
  );
  const state = await snapshot(repo);
  const row = state.transactions[0]!;
  const update = {
    target: "transaction" as const,
    action: "update" as const,
    id: row.id,
    revision: row.revision,
    draft: { ...buy(bank), weight: "0,25" },
  };
  const remove = {
    target: "transaction" as const,
    action: "delete" as const,
    id: row.id,
    revision: row.revision,
  };
  expect(() => previewGoldCorrection(state, update, today)).toThrow(
    /diarsipkan/,
  );
  expect(() => previewGoldCorrection(state, remove, today)).toThrow(
    /diarsipkan/,
  );
  await expect(
    createGoldTransaction(repo, crypto.randomUUID(), buy(bank), today),
  ).rejects.toMatchObject({ field: "accountId" });
  await expect(
    commitGoldCorrection(
      repo,
      crypto.randomUUID(),
      remove,
      previewGoldCorrection(
        {
          ...state,
          accounts: accounts.map((a) =>
            a.id === bank ? { ...a, archivedAt: null } : a,
          ),
        },
        remove,
        today,
      ).impact,
      today,
    ),
  ).rejects.toMatchObject({ code: "account-archived" });
  expect(await snapshot(repo)).toEqual(state);
  expect(cash).toBeTruthy();
});
