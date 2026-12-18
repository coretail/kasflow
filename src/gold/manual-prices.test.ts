// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readProfile, startProfile } from "../accounts/accounts";
import { createDatabase } from "../data/database";
import { createGoldPriceCacheRepository } from "../data/gold-price-cache";
import { createLocalRepository } from "../data/repository";
import { StorageError } from "../data/storage-error";
import { completeGoldPrices } from "../domain/fixtures/gold-prices";
import type { GoldPricePoint } from "../domain/gold-prices";
import {
  createGoldOpening,
  createGoldTransaction,
  GoldInputError,
} from "./ledger";
import {
  createGoldManualPrice,
  deleteGoldManualPrice,
  manualPriceInput,
  updateGoldManualPrice,
} from "./manual-prices";
import {
  automaticGoldPriceHistory,
  resolveGoldPriceReferences,
} from "./price-reference";

const today = "2026-12-18";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  vi.unstubAllGlobals();
});

async function setup() {
  const indexedDB = new IDBFactory();
  const options = { indexedDB, IDBKeyRange };
  const db = createDatabase("manual-price-test", options);
  databases.push(db);
  const repo = createLocalRepository(db);
  await startProfile(
    repo,
    crypto.randomUUID(),
    {
      name: "Dompet sintetis",
      openingDate: "2026-12-01",
      openingBalance: "10000000",
    },
    today,
  );
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "2000000",
  });
  const [account] = await repo.list("accounts");
  if (!account) throw new Error("Test requires an account");
  await createGoldTransaction(
    repo,
    crypto.randomUUID(),
    {
      kind: "gold_buy",
      brand: "ANTAM",
      weight: "0.5",
      pricePerGram: "2.000.000",
      accountId: account.id,
      date: "2026-12-15",
      notes: "",
    },
    today,
  );
  return { db, repo, options };
}

function draft(changes: Partial<Parameters<typeof manualPriceInput>[0]> = {}) {
  return {
    brand: "UBS",
    publishedDate: today,
    buybackPerGram: "2.150.000",
    ...changes,
  };
}

describe("manual gold price input", () => {
  it("normalizes brands and accepts today or past positive safe Rupiah", () => {
    expect(
      manualPriceInput(
        draft({
          brand: "  logam  nusantara ",
          publishedDate: "2026-12-17",
          buybackPerGram: "2.150.000",
        }),
        today,
      ),
    ).toEqual({
      brand: "Logam Nusantara",
      publishedDate: "2026-12-17",
      buybackPerGram: 2_150_000,
    });
  });

  it.each([
    ["empty brand", { brand: "  " }, "brand"],
    ["future date", { publishedDate: "2026-12-19" }, "publishedDate"],
    ["invalid date", { publishedDate: "2026-02-30" }, "publishedDate"],
    ["zero buyback", { buybackPerGram: "0" }, "buybackPerGram"],
    ["negative buyback", { buybackPerGram: "-1" }, "buybackPerGram"],
    ["fractional buyback", { buybackPerGram: "2.150.000,5" }, "buybackPerGram"],
    [
      "unsafe buyback",
      { buybackPerGram: "9.007.199.254.740.992" },
      "buybackPerGram",
    ],
  ])("rejects %s", (_, changes, field) => {
    expect(() => manualPriceInput(draft(changes), today)).toThrow(
      GoldInputError,
    );
    try {
      manualPriceInput(draft(changes), today);
    } catch (error) {
      expect((error as GoldInputError).field).toBe(field);
    }
  });
});

describe("manual gold price persistence", () => {
  it("creates, edits, rejects two-tab conflicts, and deletes without touching cash, grams, or public cache", async () => {
    const { db, repo, options } = await setup();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const cache = createGoldPriceCacheRepository(db);
    await cache.write(completeGoldPrices, { today });
    const cacheBefore = await cache.read();
    const before = await readProfile(repo, today);
    const secondDb = createDatabase("manual-price-test", options);
    databases.push(secondDb);
    const secondRepo = createLocalRepository(secondDb);

    await createGoldManualPrice(
      repo,
      crypto.randomUUID(),
      draft({ brand: "  ubs " }),
      today,
    );
    const [created] = await repo.list("goldManualPrices");
    expect(created).toMatchObject({
      brand: "UBS",
      publishedDate: today,
      buybackPerGram: 2_150_000,
      revision: 1,
    });
    await expect(
      createGoldManualPrice(repo, crypto.randomUUID(), draft(), today),
    ).rejects.toMatchObject({ code: "invalid", field: "brand" });

    const staleRow = (await secondRepo.list("goldManualPrices"))[0]!;
    await updateGoldManualPrice(
      repo,
      crypto.randomUUID(),
      created!,
      draft({ buybackPerGram: "2.200.000", publishedDate: "2026-12-17" }),
      today,
    );
    const [updated] = await repo.list("goldManualPrices");
    expect(updated).toMatchObject({
      id: created!.id,
      revision: 2,
      buybackPerGram: 2_200_000,
      publishedDate: "2026-12-17",
    });

    await expect(
      updateGoldManualPrice(
        secondRepo,
        crypto.randomUUID(),
        staleRow,
        draft({ buybackPerGram: "2.300.000" }),
        today,
      ),
    ).rejects.toMatchObject({ code: "stale" });
    await expect(
      deleteGoldManualPrice(secondRepo, crypto.randomUUID(), staleRow),
    ).rejects.toMatchObject({ code: "stale" });
    expect(await repo.list("goldManualPrices")).toEqual([updated]);

    const afterEdit = await readProfile(repo, today);
    expect(afterEdit.accounts).toEqual(before.accounts);
    expect(afterEdit.transactions).toEqual(before.transactions);
    expect(afterEdit.goldOpenings).toEqual(before.goldOpenings);
    expect(afterEdit.balances).toEqual(before.balances);
    expect(await cache.read()).toEqual(cacheBefore);

    await deleteGoldManualPrice(repo, crypto.randomUUID(), updated!);
    expect(await repo.list("goldManualPrices")).toEqual([]);
    const afterDelete = await readProfile(repo, today);
    expect(afterDelete.accounts).toEqual(before.accounts);
    expect(afterDelete.transactions).toEqual(before.transactions);
    expect(afterDelete.goldOpenings).toEqual(before.goldOpenings);
    expect(afterDelete.balances).toEqual(before.balances);
    expect(await cache.read()).toEqual(cacheBefore);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects stale or missing profile operations", async () => {
    const indexedDB = new IDBFactory();
    const db = createDatabase("manual-price-no-profile", {
      indexedDB,
      IDBKeyRange,
    });
    databases.push(db);
    const repo = createLocalRepository(db);
    await expect(
      createGoldManualPrice(repo, crypto.randomUUID(), draft(), today),
    ).rejects.toMatchObject({ code: "profile-required" });
  });

  it("keeps public cache validation errors typed as private invalid input", () => {
    expect(() => manualPriceInput(draft({ brand: "" }), today)).toThrow(
      StorageError,
    );
  });
});

describe("gold price references", () => {
  function point(
    brand: string,
    publishedDate: string,
    sellPerGram: number,
    buybackPerGram: number,
    source = "fixture",
  ): GoldPricePoint {
    return {
      brand: brand as GoldPricePoint["brand"],
      source,
      publishedDate,
      sellPerGram,
      buybackPerGram,
      fetchedAt: `${publishedDate}T03:00:00.000Z`,
    };
  }

  function manual(
    brand: string,
    publishedDate: string,
    buybackPerGram: number,
  ) {
    return {
      id: crypto.randomUUID(),
      createdAt: "2026-12-18T03:00:00.000Z",
      updatedAt: "2026-12-18T03:00:00.000Z",
      revision: 1,
      brand,
      publishedDate,
      buybackPerGram,
    };
  }

  it("uses the latest reference per brand and lets automatic win on the same date", () => {
    const antam = point("ANTAM", "2026-12-18", 2_500_000, 2_200_000);
    const ubsYesterday = point("UBS", "2026-12-17", 2_450_000, 2_150_000);
    const manualUbs = manual("UBS", "2026-12-18", 2_180_000);
    const manualGaleri = manual("Galeri 24", "2026-12-18", 2_120_000);

    const manualWins = resolveGoldPriceReferences(
      [antam, ubsYesterday],
      [manualUbs, manualGaleri],
    );
    expect(manualWins.get("ANTAM")).toMatchObject({
      kind: "automatic",
      reason: "automatic-only",
    });
    expect(manualWins.get("UBS")).toMatchObject({
      kind: "manual",
      reason: "manual-newer",
      buybackPerGram: 2_180_000,
      publishedDate: "2026-12-18",
      source: "Manual",
    });
    expect(manualWins.get("Galeri 24")).toMatchObject({
      kind: "manual",
      reason: "manual-only",
    });

    const automaticToday = point("UBS", "2026-12-18", 2_460_000, 2_160_000);
    const automaticWins = resolveGoldPriceReferences(
      [antam, ubsYesterday, automaticToday],
      [manualUbs, manualGaleri],
    );
    expect(automaticWins.get("UBS")).toMatchObject({
      kind: "automatic",
      reason: "automatic-same-date",
      buybackPerGram: 2_160_000,
      source: "fixture",
    });
    expect(automaticWins.get("UBS")?.manual).toEqual(manualUbs);

    const automaticNewer = resolveGoldPriceReferences(
      [antam, automaticToday],
      [manual("UBS", "2026-12-17", 2_180_000)],
    );
    expect(automaticNewer.get("UBS")).toMatchObject({
      kind: "automatic",
      reason: "automatic-newer",
      buybackPerGram: 2_160_000,
    });
  });

  it("keeps manual references out of provider chart history", () => {
    const points = [
      point("ANTAM", "2026-12-17", 2_490_000, 2_190_000),
      point("ANTAM", "2026-12-18", 2_500_000, 2_200_000),
    ];
    const manualAntam = manual("ANTAM", "2026-12-18", 2_300_000);
    const references = resolveGoldPriceReferences(points, [manualAntam]);
    expect(references.get("ANTAM")?.kind).toBe("automatic");
    expect(automaticGoldPriceHistory(points, "ANTAM")).toEqual(points);
    expect(automaticGoldPriceHistory(points, "ANTAM")).not.toContainEqual(
      expect.objectContaining({ buybackPerGram: 2_300_000 }),
    );
  });

  it("returns no references for a new profile with no cache or manual price", () => {
    expect(resolveGoldPriceReferences([], []).size).toBe(0);
  });
});
