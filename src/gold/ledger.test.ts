// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it, vi } from "vitest";
import { startProfile, readProfile } from "../accounts/accounts";
import { createDatabase } from "../data/database";
import { createLocalRepository } from "../data/repository";
import { periodCashFlow } from "../domain/cash-flow";
import {
  createGoldOpening,
  createGoldTransaction,
  goldBalances,
  goldTransactionImpact,
  goldTransactionInput,
  previewGoldTransaction,
} from "./ledger";

const today = "2026-12-15";
const dbs: ReturnType<typeof createDatabase>[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  vi.useRealTimers();
});
async function setup() {
  const indexedDB = new IDBFactory();
  const connect = () => {
    const db = createDatabase("gold-ledger-test", { indexedDB, IDBKeyRange });
    dbs.push(db);
    return createLocalRepository(db);
  };
  const repo = connect();
  await startProfile(
    repo,
    crypto.randomUUID(),
    { name: "Tunai", openingBalance: "2.000.000", openingDate: "2026-12-01" },
    today,
  );
  const profile = await readProfile(repo, today);
  return { repo, connect, accountId: profile.accounts[0]!.id };
}
const opening = { brand: "antam", weight: "1", openingCost: "" };
const draft = (
  accountId: string,
  kind: "gold_buy" | "gold_sell",
  brand = "ANTAM",
) => ({
  kind,
  brand,
  weight: kind === "gold_buy" ? "0,125" : "0,025",
  pricePerGram: kind === "gold_buy" ? "2.000.000" : "2.100.000",
  accountId,
  date: today,
  notes: " catatan ",
});

it("reconciles AC16, idempotent clicks, and reopening", async () => {
  const { repo, connect, accountId } = await setup();
  const openingOp = crypto.randomUUID();
  await createGoldOpening(repo, openingOp, opening);
  expect(await createGoldOpening(repo, openingOp, opening)).toBe(
    "already-committed",
  );
  expect((await readProfile(repo, today)).transactions).toHaveLength(0);
  const buyOp = crypto.randomUUID();
  expect(
    await createGoldTransaction(
      repo,
      buyOp,
      draft(accountId, "gold_buy"),
      today,
    ),
  ).toBe("committed");
  expect(
    await createGoldTransaction(
      repo,
      buyOp,
      draft(accountId, "gold_buy"),
      today,
    ),
  ).toBe("already-committed");
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    draft(accountId, "gold_sell"),
    today,
  );
  const profile = await readProfile(connect(), today);
  expect(profile.goldOpenings).toHaveLength(1);
  expect(profile.goldOpenings[0]).toMatchObject({
    brand: "ANTAM",
    openingCost: null,
    weightUnits: 10000,
  });
  expect(profile.transactions).toHaveLength(2);
  expect(profile.transactions.map((row) => row.title).sort()).toEqual([
    "Beli emas ANTAM",
    "Jual emas ANTAM",
  ]);
  expect(profile.transactions.every((row) => row.notes === "catatan")).toBe(
    true,
  );
  expect(
    goldBalances(profile.goldOpenings, profile.transactions),
  ).toMatchObject({ total: 11000, byBrand: new Map([["ANTAM", 11000]]) });
  expect(profile.balances.total).toBe(1_802_500);
  expect(
    periodCashFlow(profile.transactions, {
      start: "2026-12-01",
      end: "2026-12-31",
    }),
  ).toMatchObject({
    investmentOut: 250_000,
    investmentIn: 52_500,
    income: 0,
    expense: 0,
  });
});

it("rejects duplicate opening, insufficient stock, invalid fields, and rolls back operations", async () => {
  const { repo, accountId } = await setup();
  await createGoldOpening(repo, crypto.randomUUID(), opening);
  await expect(
    createGoldOpening(repo, crypto.randomUUID(), {
      ...opening,
      brand: " ANTAM ",
    }),
  ).rejects.toMatchObject({ field: "brand" });
  const op = crypto.randomUUID();
  await expect(
    createGoldTransaction(
      repo,
      op,
      draft(accountId, "gold_sell", "UBS"),
      today,
    ),
  ).rejects.toMatchObject({ field: "weight", brand: "UBS", date: today });
  expect(await repo.list("transactions")).toHaveLength(0);
  expect(
    await createGoldTransaction(
      repo,
      op,
      draft(accountId, "gold_buy", "UBS"),
      today,
    ),
  ).toBe("committed");
  for (const change of [
    { pricePerGram: "0" },
    { weight: "0,00001" },
    { date: "2026-11-30" },
    { date: "2026-12-16" },
    { accountId: crypto.randomUUID() },
  ]) {
    await expect(
      createGoldTransaction(
        repo,
        crypto.randomUUID(),
        { ...draft(accountId, "gold_buy"), ...change },
        today,
      ),
    ).rejects.toBeDefined();
  }
  expect(await repo.list("transactions")).toHaveLength(1);
});

it("AC18 matches decimal separators and rejects zero, fractional prices, and overflow", async () => {
  const { repo, accountId } = await setup();
  const accounts = await repo.list("accounts");
  const input = (weight: string, pricePerGram: string) =>
    goldTransactionInput(
      accounts,
      "2026-12-01",
      today,
      {
        ...draft(accountId, "gold_buy"),
        weight,
        pricePerGram,
      },
      crypto.randomUUID(),
    );

  const dot = input("0.0001", "2.005.000");
  const comma = input("0,0001", "2.005.000");
  expect(dot.amount).toBe(201);
  expect(comma).toMatchObject({
    amount: dot.amount,
    gold: dot.gold,
  });

  expect(() => input("0", "2.005.000")).toThrow();
  expect(() => input("0.00001", "2.005.000")).toThrow();
  expect(() => input("0.0001", "2.005.000,5")).toThrow();
  expect(() => input("1.0001", "9.007.199.254.740.991")).toThrow();
});

it("uses exact creation timestamp and id ordering for preview and atomic commit", async () => {
  const { repo, accountId } = await setup();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T03:00:00.000Z"));
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    draft(accountId, "gold_buy"),
    today,
  );
  const profile = await readProfile(repo, today);
  const buy = profile.transactions[0]!;
  const identity = {
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    createdAt: buy.createdAt,
  };
  const sell = draft(accountId, "gold_sell");
  const preview = previewGoldTransaction(
    profile.goldOpenings,
    profile.transactions,
    profile.accounts,
    profile.settings!.startDate,
    today,
    sell,
    identity,
  );
  expect(preview.afterGold.total).toBe(1000);
  expect(() =>
    previewGoldTransaction(
      profile.goldOpenings,
      profile.transactions,
      profile.accounts,
      profile.settings!.startDate,
      today,
      sell,
      { ...identity, id: "00000000-0000-4000-8000-000000000000" },
    ),
  ).toThrow(/tidak cukup/);
  vi.setSystemTime(new Date("2026-12-15T03:00:01.000Z"));
  await createGoldTransaction(repo, crypto.randomUUID(), sell, today);
  const after = await readProfile(repo, today);
  expect(goldBalances(after.goldOpenings, after.transactions).total).toBe(
    preview.afterGold.total,
  );
  expect(
    after.transactions.find((row) => row.kind === "gold_sell")?.createdAt,
  ).toBe("2026-12-15T03:00:01.000Z");
});

it("warns about negative cash and rejects backdated sales before a purchase", async () => {
  const { repo, accountId } = await setup();
  const profile = await readProfile(repo, today);
  const costly = { ...draft(accountId, "gold_buy"), weight: "2" };
  const preview = previewGoldTransaction(
    profile.goldOpenings,
    profile.transactions,
    profile.accounts,
    profile.settings!.startDate,
    today,
    costly,
    { id: crypto.randomUUID(), createdAt: "2026-12-15T00:00:00.000Z" },
  );
  expect(preview.cash).toMatchObject({
    before: 2_000_000,
    after: -2_000_000,
    negative: true,
  });
  await createGoldTransaction(repo, crypto.randomUUID(), costly, today);
  await expect(
    createGoldTransaction(
      repo,
      crypto.randomUUID(),
      { ...draft(accountId, "gold_sell"), date: "2026-12-14" },
      today,
    ),
  ).rejects.toMatchObject({ field: "weight", date: "2026-12-14" });
  expect((await readProfile(repo, today)).transactions).toHaveLength(1);
});

it("serializes simultaneous duplicate clicks and rolls back a failed write", async () => {
  const { repo, connect, accountId } = await setup();
  const other = connect();
  const operation = crypto.randomUUID();
  const results = await Promise.all([
    createGoldTransaction(repo, operation, draft(accountId, "gold_buy"), today),
    createGoldTransaction(
      other,
      operation,
      draft(accountId, "gold_buy"),
      today,
    ),
  ]);
  expect(results.sort()).toEqual(["already-committed", "committed"]);
  expect(await repo.list("transactions")).toHaveLength(1);
  const db = dbs[0]!;
  const failOperation = crypto.randomUUID();
  const fail = () => {
    throw new DOMException("Kuota sintetis", "QuotaExceededError");
  };
  db.table("operations").hook("creating", fail);
  await expect(
    createGoldTransaction(
      repo,
      failOperation,
      draft(accountId, "gold_buy"),
      today,
    ),
  ).rejects.toMatchObject({ code: "quota" });
  db.table("operations").hook("creating").unsubscribe(fail);
  expect(await repo.list("transactions")).toHaveLength(1);
  expect(
    await createGoldTransaction(
      repo,
      failOperation,
      draft(accountId, "gold_buy"),
      today,
    ),
  ).toBe("committed");
  expect(await repo.list("transactions")).toHaveLength(2);
});

it("rejects stale purchase previews across connections without partial writes and allows reviewed retry", async () => {
  const { repo, connect, accountId } = await setup();
  const purchase = {
    ...draft(accountId, "gold_buy"),
    weight: "1",
    pricePerGram: "2.000.000",
    notes: "",
  };
  const initial = await readProfile(repo, today);
  const firstId = crypto.randomUUID();
  const preview = previewGoldTransaction(
    initial.goldOpenings,
    initial.transactions,
    initial.accounts,
    initial.settings!.startDate,
    today,
    purchase,
    { id: firstId, createdAt: new Date().toISOString() },
  );
  const approved = goldTransactionImpact(preview);
  expect(approved).toEqual({
    cash: { accountId, before: 2_000_000, after: 0 },
    gold: { brand: "ANTAM", before: 0, after: 10000 },
  });
  await createGoldTransaction(connect(), crypto.randomUUID(), purchase, today, {
    id: firstId,
    approved,
  });
  await expect(
    createGoldTransaction(repo, crypto.randomUUID(), purchase, today, {
      id: crypto.randomUUID(),
      approved,
    }),
  ).rejects.toMatchObject({ code: "balance-changed" });
  expect((await readProfile(connect(), today)).transactions).toHaveLength(1);

  const latestState = await readProfile(repo, today);
  const secondId = crypto.randomUUID();
  const latest = previewGoldTransaction(
    latestState.goldOpenings,
    latestState.transactions,
    latestState.accounts,
    latestState.settings!.startDate,
    today,
    purchase,
    { id: secondId, createdAt: new Date().toISOString() },
  );
  expect(latest.cash).toMatchObject({
    before: 0,
    after: -2_000_000,
    negative: true,
  });
  expect(latest.afterGold.byBrand.get("ANTAM")).toBe(20000);
  const operation = crypto.randomUUID();
  const results = await Promise.all([
    createGoldTransaction(repo, operation, purchase, today, {
      id: secondId,
      approved: goldTransactionImpact(latest),
    }),
    createGoldTransaction(connect(), operation, purchase, today, {
      id: secondId,
      approved: goldTransactionImpact(latest),
    }),
  ]);
  expect(results.sort()).toEqual(["already-committed", "committed"]);
  const final = await readProfile(connect(), today);
  expect(final.transactions).toHaveLength(2);
  expect(final.balances.total).toBe(-2_000_000);
  expect(
    goldBalances(final.goldOpenings, final.transactions).byBrand.get("ANTAM"),
  ).toBe(20000);
});

it("rejects stale sale previews when another connection changes or exhausts brand stock", async () => {
  const { repo, connect, accountId } = await setup();
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "",
  });
  const initial = await readProfile(repo, today);
  const sale = {
    ...draft(accountId, "gold_sell"),
    weight: "0,25",
    notes: "",
  };
  const approved = goldTransactionImpact(
    previewGoldTransaction(
      initial.goldOpenings,
      initial.transactions,
      initial.accounts,
      initial.settings!.startDate,
      today,
      sale,
      { id: crypto.randomUUID(), createdAt: new Date().toISOString() },
    ),
  );
  await createGoldTransaction(
    connect(),
    crypto.randomUUID(),
    { ...draft(accountId, "gold_buy"), weight: "0,5", notes: "" },
    today,
  );
  await expect(
    createGoldTransaction(repo, crypto.randomUUID(), sale, today, { approved }),
  ).rejects.toMatchObject({ code: "balance-changed" });
  expect((await readProfile(connect(), today)).transactions).toHaveLength(1);

  const second = await setup();
  await createGoldOpening(second.repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "",
  });
  const beforeOtherSale = await readProfile(second.repo, today);
  const laterSale = {
    ...draft(second.accountId, "gold_sell"),
    weight: "0,75",
    date: "2026-12-15",
    notes: "",
  };
  const stale = goldTransactionImpact(
    previewGoldTransaction(
      beforeOtherSale.goldOpenings,
      beforeOtherSale.transactions,
      beforeOtherSale.accounts,
      beforeOtherSale.settings!.startDate,
      today,
      laterSale,
      { id: crypto.randomUUID(), createdAt: new Date().toISOString() },
    ),
  );
  await createGoldTransaction(
    second.connect(),
    crypto.randomUUID(),
    {
      ...draft(second.accountId, "gold_sell"),
      weight: "0,5",
      date: "2026-12-14",
      notes: "",
    },
    today,
  );
  await expect(
    createGoldTransaction(second.repo, crypto.randomUUID(), laterSale, today, {
      approved: stale,
    }),
  ).rejects.toMatchObject({
    field: "weight",
    brand: "ANTAM",
    date: "2026-12-15",
  });
  const after = await readProfile(second.connect(), today);
  expect(after.transactions).toHaveLength(1);
  expect(
    goldBalances(after.goldOpenings, after.transactions).byBrand.get("ANTAM"),
  ).toBe(5000);
});

it("uses real ordering metadata when the device clock moves backward on the same date", async () => {
  const { repo, accountId } = await setup();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T03:00:00.000Z"));
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    draft(accountId, "gold_buy"),
    today,
  );
  const profile = await readProfile(repo, today);
  const sale = draft(accountId, "gold_sell");
  const saleId = crypto.randomUUID();
  vi.setSystemTime(new Date("2026-12-15T02:59:00.000Z"));
  expect(() =>
    previewGoldTransaction(
      profile.goldOpenings,
      profile.transactions,
      profile.accounts,
      profile.settings!.startDate,
      today,
      sale,
      { id: saleId, createdAt: new Date().toISOString() },
    ),
  ).toThrow(/ANTAM tidak cukup pada 2026-12-15/);
  await expect(
    createGoldTransaction(repo, crypto.randomUUID(), sale, today, {
      id: saleId,
    }),
  ).rejects.toMatchObject({
    field: "weight",
    brand: "ANTAM",
    date: today,
  });
  const after = await readProfile(repo, today);
  expect(after.transactions).toHaveLength(1);
  expect(goldBalances(after.goldOpenings, after.transactions).total).toBe(1250);
});

it("matches preview and commit ordering when the clock moves forward with shared metadata", async () => {
  const { repo, accountId } = await setup();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T03:00:00.000Z"));
  const buyId = "10000000-0000-4000-8000-000000000000";
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    draft(accountId, "gold_buy"),
    today,
    { id: buyId },
  );
  const profile = await readProfile(repo, today);
  const buy = profile.transactions[0]!;
  expect(buy).toMatchObject({
    id: buyId,
    createdAt: "2026-12-15T03:00:00.000Z",
  });
  vi.setSystemTime(new Date("2026-12-15T03:05:00.000Z"));
  const sale = draft(accountId, "gold_sell");
  const saleId = "20000000-0000-4000-8000-000000000000";
  const identity = { id: saleId, createdAt: new Date().toISOString() };
  const preview = previewGoldTransaction(
    profile.goldOpenings,
    profile.transactions,
    profile.accounts,
    profile.settings!.startDate,
    today,
    sale,
    identity,
  );
  expect(preview.afterGold.total).toBe(1000);
  await createGoldTransaction(repo, crypto.randomUUID(), sale, today, {
    id: saleId,
  });
  const after = await readProfile(repo, today);
  const storedSale = after.transactions.find((row) => row.kind === "gold_sell");
  expect(storedSale).toMatchObject({
    id: saleId,
    createdAt: identity.createdAt,
    amount: 52_500,
    gold: { brand: "ANTAM", weightUnits: 250, pricePerGram: 2_100_000 },
  });
  expect(goldBalances(after.goldOpenings, after.transactions).total).toBe(
    preview.afterGold.total,
  );
});

it("orders identical createdAt values by ID for both preview and commit", async () => {
  const { repo, accountId } = await setup();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T03:00:00.000Z"));
  const buyId = "10000000-0000-4000-8000-000000000000";
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    draft(accountId, "gold_buy"),
    today,
    { id: buyId },
  );
  const profile = await readProfile(repo, today);
  const buy = profile.transactions[0]!;
  const sale = draft(accountId, "gold_sell");
  const beforeId = "00000000-0000-4000-8000-000000000000";
  expect(() =>
    previewGoldTransaction(
      profile.goldOpenings,
      profile.transactions,
      profile.accounts,
      profile.settings!.startDate,
      today,
      sale,
      { id: beforeId, createdAt: buy.createdAt },
    ),
  ).toThrow(/ANTAM tidak cukup pada 2026-12-15/);
  await expect(
    createGoldTransaction(repo, crypto.randomUUID(), sale, today, {
      id: beforeId,
    }),
  ).rejects.toMatchObject({
    field: "weight",
    brand: "ANTAM",
    date: today,
  });
  const afterId = "20000000-0000-4000-8000-000000000000";
  const preview = previewGoldTransaction(
    profile.goldOpenings,
    profile.transactions,
    profile.accounts,
    profile.settings!.startDate,
    today,
    sale,
    { id: afterId, createdAt: buy.createdAt },
  );
  expect(preview.afterGold.total).toBe(1000);
  await createGoldTransaction(repo, crypto.randomUUID(), sale, today, {
    id: afterId,
  });
  const after = await readProfile(repo, today);
  expect(after.transactions).toHaveLength(2);
  expect(
    after.transactions.find((row) => row.kind === "gold_sell"),
  ).toMatchObject({ id: afterId, createdAt: buy.createdAt });
  expect(goldBalances(after.goldOpenings, after.transactions).total).toBe(1000);
});
