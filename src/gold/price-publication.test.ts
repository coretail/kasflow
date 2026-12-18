// @vitest-environment node
import { describe, expect, it } from "vitest";
import type {
  GoldPriceBrand,
  GoldPricePoint,
  GoldPricesFile,
} from "../domain/gold-prices";
import {
  latestGoldPriceDate,
  mergeGoldPriceObservations,
  type MergeGoldPricesInput,
} from "./price-publication";

const today = "2026-12-18";
const generatedAt = "2026-12-18T03:00:00.000Z";
const now = new Date("2026-12-18T03:05:00.000Z");
const fetchedAt = "2026-12-18T03:00:00.000Z";

function point(
  brand: GoldPriceBrand,
  publishedDate: string,
  sellPerGram: number,
  buybackPerGram: number,
  pointFetchedAt = "2026-12-18T02:55:00.000Z",
): GoldPricePoint {
  return {
    brand,
    source: "fixture",
    publishedDate,
    sellPerGram,
    buybackPerGram,
    fetchedAt: pointFetchedAt,
  };
}

function file(
  prices: GoldPricePoint[],
  fileGeneratedAt = "2026-12-18T03:00:00.000Z",
): GoldPricesFile {
  return { schemaVersion: 1, generatedAt: fileGeneratedAt, prices };
}

function merge(
  changes: Partial<MergeGoldPricesInput>,
): ReturnType<typeof mergeGoldPriceObservations> {
  return mergeGoldPriceObservations({
    existing: null,
    observations: [],
    requestedBrands: ["ANTAM", "UBS", "Galeri 24"],
    today,
    now,
    generatedAt,
    fetchedAt,
    ...changes,
  });
}

describe("gold price publication merge", () => {
  it("merges partial data and collapses identical duplicate rows", () => {
    const antam = point("ANTAM", today, 2_500_000, 2_200_000);
    const result = merge({
      observations: [
        antam,
        { ...antam },
        point("UBS", today, 2_450_000, 2_150_000),
      ],
    });

    expect(result.outcomes.ANTAM?.status).toBe("updated");
    expect(result.outcomes.UBS?.status).toBe("updated");
    expect(result.outcomes["Galeri 24"]).toBeUndefined();
    expect(result.file.prices).toHaveLength(2);
    expect(result.file.generatedAt).toBe(generatedAt);
    expect(result.file.prices[0]?.fetchedAt).toBe(fetchedAt);
    expect(latestGoldPriceDate(result.file, "UBS")).toBe(today);
    expect(latestGoldPriceDate(result.file, "Galeri 24")).toBeNull();
  });

  it("rejects conflicting duplicate rows and preserves the valid stored point", () => {
    const stored = point("ANTAM", today, 2_500_000, 2_200_000);
    const result = merge({
      existing: file([stored]),
      requestedBrands: ["ANTAM"],
      observations: [
        point("ANTAM", today, 2_510_000, 2_210_000),
        point("ANTAM", today, 2_520_000, 2_220_000),
      ],
    });

    expect(result.outcomes.ANTAM?.status).toBe("invalid");
    expect(result.file.prices).toEqual([stored]);
  });

  it.each([
    ["extra variant field", { variant: "Batik" }],
    ["wrong fraction field", { weightGram: 0.5 }],
    ["future publication date", { publishedDate: "2026-12-19" }],
    ["zero sell price", { sellPerGram: 0 }],
    ["unsafe buyback price", { buybackPerGram: Number.MAX_SAFE_INTEGER + 1 }],
  ])("rejects %s without replacing valid data", (_, changes) => {
    const stored = point("ANTAM", today, 2_500_000, 2_200_000);
    const candidate = {
      ...point("ANTAM", today, 2_510_000, 2_210_000),
      ...changes,
    };
    const result = merge({
      existing: file([stored]),
      requestedBrands: ["ANTAM"],
      observations: [candidate],
    });

    expect(result.outcomes.ANTAM?.status).toBe("invalid");
    expect(result.file.prices).toEqual([stored]);
  });

  it("rejects non-standard brands and observations for brands not requested", () => {
    const result = merge({
      requestedBrands: ["ANTAM"],
      observations: [
        point("ANTAM", today, 2_500_000, 2_200_000),
        {
          ...point("ANTAM", today, 2_500_000, 2_200_000),
          brand: "ANTAM BATIK",
        },
        point("UBS", today, 2_450_000, 2_150_000),
      ],
    });

    expect(result.file.prices).toHaveLength(1);
    expect(result.file.prices[0]?.brand).toBe("ANTAM");
    expect(result.rejected.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps the stored latest point when the source returns an older date", () => {
    const latest = point("ANTAM", today, 2_500_000, 2_200_000);
    const previous = point("ANTAM", "2026-12-17", 2_490_000, 2_190_000);
    const result = merge({
      existing: file([latest, previous]),
      requestedBrands: ["ANTAM"],
      observations: [point("ANTAM", "2026-12-17", 2_600_000, 2_300_000)],
    });

    expect(result.outcomes.ANTAM).toEqual({
      status: "stale",
      latestPublishedDate: today,
    });
    expect(result.file.prices).toEqual([previous, latest]);
  });

  it("replaces the point on same-day correction without duplicating it", () => {
    const result = merge({
      existing: file([point("ANTAM", today, 2_500_000, 2_200_000)]),
      requestedBrands: ["ANTAM"],
      observations: [point("ANTAM", today, 2_550_000, 2_250_000)],
    });

    expect(result.outcomes.ANTAM?.status).toBe("corrected");
    expect(result.file.prices).toHaveLength(1);
    expect(result.file.prices[0]).toMatchObject({
      brand: "ANTAM",
      publishedDate: today,
      sellPerGram: 2_550_000,
      buybackPerGram: 2_250_000,
    });
  });

  it("retains 30 Jakarta calendar days inclusive and each brand's latest older point", () => {
    const existing = file([
      point("ANTAM", "2026-11-18", 2_400_000, 2_100_000),
      point("ANTAM", "2026-11-19", 2_410_000, 2_110_000),
      point("ANTAM", "2026-12-01", 2_430_000, 2_130_000),
      point("UBS", "2026-11-01", 2_300_000, 2_000_000),
      point("Galeri 24", "2026-12-17", 2_350_000, 2_050_000),
    ]);
    const result = merge({
      existing,
      requestedBrands: [],
    });

    expect(
      result.file.prices.map((price) => [
        price.brand,
        price.publishedDate,
        price.sellPerGram,
      ]),
    ).toEqual([
      ["ANTAM", "2026-11-19", 2_410_000],
      ["ANTAM", "2026-12-01", 2_430_000],
      ["UBS", "2026-11-01", 2_300_000],
      ["Galeri 24", "2026-12-17", 2_350_000],
    ]);
  });
});
