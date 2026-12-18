// @vitest-environment node
import { describe, expect, it } from "vitest";
import { normalizeLegacyBackup } from "./backup-legacy";
import fixture from "./fixtures/backup-v1.json";
import { StorageError } from "./storage-error";

const today = "2026-12-18";

function legacyFixture() {
  return structuredClone(fixture);
}

function opening(overrides: Record<string, unknown> = {}) {
  return {
    id: "b0000000-0000-4000-8000-000000000001",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    revision: 1,
    brand: "ANTAM",
    weightUnits: 10_000,
    ...overrides,
  };
}

function manualPrice(overrides: Record<string, unknown> = {}) {
  return {
    id: "c0000000-0000-4000-8000-000000000001",
    createdAt: "2026-12-18T03:00:00.000Z",
    updatedAt: "2026-12-18T03:00:00.000Z",
    revision: 1,
    brand: "UBS",
    publishedDate: "2026-12-18",
    buybackPerGram: 2_150_000,
    ...overrides,
  };
}

function expectsInvalid(input: unknown) {
  try {
    normalizeLegacyBackup(input, { today });
  } catch (error) {
    expect(error).toBeInstanceOf(StorageError);
    expect((error as StorageError).code).toBe("invalid");
    return;
  }
  throw new Error("Expected invalid backup");
}

describe("legacy backup normalization", () => {
  it("normalizes the legacy v1 fixture with empty gold stores and no private cache", () => {
    const input = legacyFixture();
    const result = normalizeLegacyBackup(input, { today });

    expect(result.legacy).toBe(true);
    expect(result.backup.app).toBe("KasFlow");
    expect(result.backup.schemaVersion).toBe(1);
    expect(result.backup.exportedAt).toBe(fixture.exportedAt);
    expect(result.backup.data.goldOpenings).toEqual([]);
    expect(result.backup.data.goldManualPrices).toEqual([]);
    expect(result.backup.data.accounts).toEqual(fixture.data.accounts);
    expect(result.backup.data.settings).toEqual(fixture.data.settings);
    expect(result.backup.data).not.toHaveProperty("goldPriceCache");
    expect(input.data).not.toHaveProperty("goldOpenings");
    expect(input.data).not.toHaveProperty("goldManualPrices");
  });

  it("fills missing openingCost with null while keeping existing private manual prices", () => {
    const input = legacyFixture();
    (input.data as Record<string, unknown>).goldOpenings = [
      opening(),
      opening({ brand: "UBS", weightUnits: 5_000, openingCost: 700_000 }),
    ];
    (input.data as Record<string, unknown>).goldManualPrices = [manualPrice()];

    const result = normalizeLegacyBackup(input, { today });

    expect(result.legacy).toBe(true);
    expect(result.backup.data.goldOpenings).toEqual([
      opening({ openingCost: null }),
      opening({ brand: "UBS", weightUnits: 5_000, openingCost: 700_000 }),
    ]);
    expect(result.backup.data.goldManualPrices).toEqual([manualPrice()]);
  });

  it("marks a current backup with explicit empty and null fields as non-legacy", () => {
    const input = legacyFixture();
    (input.data as Record<string, unknown>).goldOpenings = [
      opening({ openingCost: null }),
    ];
    (input.data as Record<string, unknown>).goldManualPrices = [];

    const result = normalizeLegacyBackup(input, { today });

    expect(result.legacy).toBe(false);
    expect(result.backup.data.goldOpenings).toEqual([
      opening({ openingCost: null }),
    ]);
    expect(result.backup.data.goldManualPrices).toEqual([]);
  });

  it("rejects present but invalid data instead of treating it as legacy", () => {
    const wrongShape = legacyFixture();
    (wrongShape.data as Record<string, unknown>).goldOpenings = null;
    expectsInvalid(wrongShape);

    const wrongManualShape = legacyFixture();
    (wrongManualShape.data as Record<string, unknown>).goldManualPrices = {};
    expectsInvalid(wrongManualShape);

    const wrongOpeningCost = legacyFixture();
    (wrongOpeningCost.data as Record<string, unknown>).goldOpenings = [
      opening({ openingCost: 0 }),
    ];
    expectsInvalid(wrongOpeningCost);

    const wrongOpeningWeight = legacyFixture();
    (wrongOpeningWeight.data as Record<string, unknown>).goldOpenings = [
      opening({ weightUnits: 0, openingCost: null }),
    ];
    expectsInvalid(wrongOpeningWeight);

    const futureManual = legacyFixture();
    (futureManual.data as Record<string, unknown>).goldManualPrices = [
      manualPrice({ publishedDate: "2026-12-19" }),
    ];
    expectsInvalid(futureManual);

    const zeroBuyback = legacyFixture();
    (zeroBuyback.data as Record<string, unknown>).goldManualPrices = [
      manualPrice({ buybackPerGram: 0 }),
    ];
    expectsInvalid(zeroBuyback);

    const duplicateBrands = legacyFixture();
    (duplicateBrands.data as Record<string, unknown>).goldManualPrices = [
      manualPrice(),
      manualPrice({ id: "c0000000-0000-4000-8000-000000000002" }),
    ];
    expectsInvalid(duplicateBrands);
  });

  it("rejects unrelated or missing stores and unsupported backup roots", () => {
    const withCache = legacyFixture();
    (withCache.data as Record<string, unknown>).goldPriceCache = [];
    expectsInvalid(withCache);

    const missingCore = legacyFixture();
    delete (missingCore.data as Record<string, unknown>).accounts;
    expectsInvalid(missingCore);

    expectsInvalid({ ...legacyFixture(), schemaVersion: 2 });
    expectsInvalid({ ...legacyFixture(), app: "OtherApp" });
    expectsInvalid(null);
  });
});
