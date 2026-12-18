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
