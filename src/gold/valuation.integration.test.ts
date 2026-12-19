// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import { readProfile, startProfile } from "../accounts/accounts";
import { createDatabase } from "../data/database";
import { createLocalRepository } from "../data/repository";
import type { GoldPricePoint } from "../domain/gold-prices";
import { goldBalances } from "./ledger";
import { createGoldOpening, createGoldTransaction } from "./ledger";
import { commitGoldCorrection, previewGoldCorrection } from "./corrections";
import { isGoldRow } from "./gold-row";
import { createGoldManualPrice } from "./manual-prices";
import { resolveGoldPriceReferences } from "./price-reference";
import { goldCostBasis } from "../domain/gold-valuation";
import { goldValuation } from "./valuation";

const today = "2026-12-15";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

async function setup() {
  const indexedDB = new IDBFactory();
  const connect = () => {
    const db = createDatabase("gold-valuation-integration", {
      indexedDB,
      IDBKeyRange,
    });
    databases.push(db);
    return createLocalRepository(db);
  };
  const repo = connect();
  await startProfile(
    repo,
    crypto.randomUUID(),
    {
      name: "Tunai",
      openingBalance: "10.000.000",
      openingDate: "2026-12-01",
    },
    today,
  );
  const [account] = (await readProfile(repo, today)).accounts;
  if (!account) throw new Error("Test requires an account");
  return { repo, connect, account };
}

function snapshot(profile: Awaited<ReturnType<typeof readProfile>>) {
  return {
    openings: profile.goldOpenings,
    transactions: profile.transactions,
    accounts: profile.accounts,
    startDate: profile.settings!.startDate,
  };
}

function valuation(
  profile: Awaited<ReturnType<typeof readProfile>>,
  points: readonly GoldPricePoint[] = [],
) {
  const references = resolveGoldPriceReferences(
    points,
    profile.goldManualPrices,
  );
  return goldValuation(
    goldCostBasis(profile.goldOpenings, profile.transactions.filter(isGoldRow)),
    references,
    today,
  );
}

function automaticPoint(buybackPerGram: number): GoldPricePoint {
  return {
    brand: "ANTAM",
    source: "Fixture sintetis",
    publishedDate: today,
    sellPerGram: buybackPerGram + 300_000,
    buybackPerGram,
    fetchedAt: `${today}T03:00:00.000Z`,
  };
}

it("reconciles AC16 and keeps cash, grams and cost stable across reference changes and corrections", async () => {
  const { repo, connect, account } = await setup();
  expect((await readProfile(repo, today)).balances.total).toBe(10_000_000);

  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "2.000.000",
  });
  const afterOpening = await readProfile(connect(), today);
  expect(afterOpening.transactions).toHaveLength(0);
  expect(afterOpening.balances.total).toBe(10_000_000);
  expect(afterOpening.balances.byAccount.get(account.id)).toBe(10_000_000);

  const buy = {
    kind: "gold_buy" as const,
    brand: "ANTAM",
    weight: "0,125",
    pricePerGram: "2.000.000",
    accountId: account.id,
    date: "2026-12-10",
    notes: "",
  };
  await createGoldTransaction(repo, crypto.randomUUID(), buy, today);
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    {
      ...buy,
      kind: "gold_sell",
      weight: "0,025",
      pricePerGram: "2.100.000",
      date: "2026-12-12",
    },
    today,
  );

  const beforeReference = await readProfile(connect(), today);
  expect(
    goldBalances(beforeReference.goldOpenings, beforeReference.transactions),
  ).toMatchObject({ total: 11_000, byBrand: new Map([["ANTAM", 11_000]]) });
  expect(beforeReference.balances.total).toBe(9_802_500);
  expect(beforeReference.balances.byAccount.get(account.id)).toBe(9_802_500);
  const beforeValuation = valuation(beforeReference);
  expect(beforeValuation.totalCostBasis).toBe(2_200_000);
  expect(beforeValuation.totalRealizedGain).toBe(2_500);

  await createGoldManualPrice(
    repo,
    crypto.randomUUID(),
    { brand: "ANTAM", publishedDate: today, buybackPerGram: "2.100.000" },
    today,
  );
  const withManual = await readProfile(connect(), today);
  expect(withManual.transactions).toEqual(beforeReference.transactions);
  expect(withManual.balances).toEqual(beforeReference.balances);
  const manualValuation = valuation(withManual);
  expect(manualValuation).toMatchObject({
    totalEstimate: 2_310_000,
    totalCostBasis: 2_200_000,
    totalPotential: 110_000,
    totalPotentialPercent: 5,
    totalRealizedGain: 2_500,
  });
  expect(manualValuation.byBrand.get("ANTAM")?.price?.kind).toBe("manual");

  const withAutomatic = valuation(withManual, [automaticPoint(2_200_000)]);
  expect(withAutomatic).toMatchObject({
    totalEstimate: 2_420_000,
    totalCostBasis: 2_200_000,
    totalPotential: 220_000,
    totalRealizedGain: 2_500,
  });
  expect(withAutomatic.byBrand.get("ANTAM")?.price).toMatchObject({
    kind: "automatic",
    reason: "automatic-same-date",
  });

  const storedBuy = withManual.transactions.find(
    (row) => row.kind === "gold_buy",
  )!;
  const update = {
    target: "transaction" as const,
    action: "update" as const,
    id: storedBuy.id,
    revision: storedBuy.revision,
    draft: { ...buy, weight: "0,2" },
  };
  const updatePreview = previewGoldCorrection(
    snapshot(withManual),
    update,
    today,
  );
  await commitGoldCorrection(
    repo,
    crypto.randomUUID(),
    update,
    updatePreview.impact,
    today,
  );
  const afterEdit = await readProfile(connect(), today);
  expect(
    goldBalances(afterEdit.goldOpenings, afterEdit.transactions),
  ).toMatchObject({ total: 11_750, byBrand: new Map([["ANTAM", 11_750]]) });
  expect(afterEdit.balances.total).toBe(9_652_500);
  expect(afterEdit.balances.byAccount.get(account.id)).toBe(9_652_500);
  const editedValuation = valuation(afterEdit, [automaticPoint(2_200_000)]);
  expect(editedValuation.totalCostBasis).toBe(2_350_000);
  expect(editedValuation.totalRealizedGain).toBe(2_500);

  const storedSale = afterEdit.transactions.find(
    (row) => row.kind === "gold_sell",
  )!;
  const remove = {
    target: "transaction" as const,
    action: "delete" as const,
    id: storedSale.id,
    revision: storedSale.revision,
  };
  const removePreview = previewGoldCorrection(
    snapshot(afterEdit),
    remove,
    today,
  );
  await commitGoldCorrection(
    repo,
    crypto.randomUUID(),
    remove,
    removePreview.impact,
    today,
  );
  const afterDelete = await readProfile(connect(), today);
  expect(
    goldBalances(afterDelete.goldOpenings, afterDelete.transactions),
  ).toMatchObject({ total: 12_000, byBrand: new Map([["ANTAM", 12_000]]) });
  expect(afterDelete.balances.total).toBe(9_600_000);
  expect(afterDelete.balances.byAccount.get(account.id)).toBe(9_600_000);
  const deletedValuation = valuation(afterDelete, [automaticPoint(2_200_000)]);
  expect(deletedValuation.totalCostBasis).toBe(2_400_000);
  expect(deletedValuation.totalRealizedGain).toBe(0);
});
