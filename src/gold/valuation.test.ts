// @vitest-environment node
import { expect, it } from "vitest";
import type { GoldPricePoint } from "../domain/gold-prices";
import {
  goldCostBasis,
  type GoldCostOpening,
  type GoldCostTransaction,
} from "../domain/gold-valuation";
import type { ManualGoldPrice } from "./price-reference";
import { resolveGoldPriceReferences } from "./price-reference";
import { goldValuation, goldValuationFromLedger } from "./valuation";

const today = "2026-12-18";
const grams = (value: number) => value * 10_000;

function buy(
  id: string,
  brand: string,
  weightGrams: number,
  pricePerGram: number,
  date = "2026-12-01",
): GoldCostTransaction {
  return {
    id,
    date,
    createdAt: `${date}T03:00:00.000Z`,
    kind: "gold_buy",
    amount: (grams(weightGrams) * pricePerGram) / 10_000,
    gold: { brand, weightUnits: grams(weightGrams) },
  };
}

function sell(
  id: string,
  brand: string,
  weightGrams: number,
  pricePerGram: number,
  date = "2026-12-10",
): GoldCostTransaction {
  return {
    id,
    date,
    createdAt: `${date}T03:00:00.000Z`,
    kind: "gold_sell",
    amount: (grams(weightGrams) * pricePerGram) / 10_000,
    gold: { brand, weightUnits: grams(weightGrams) },
  };
}

function opening(
  brand: string,
  weightGrams: number,
  openingCost: number | null,
): GoldCostOpening {
  return { brand, weightUnits: grams(weightGrams), openingCost };
}

function point(
  brand: "ANTAM" | "UBS" | "Galeri 24",
  buybackPerGram: number,
  publishedDate = today,
): GoldPricePoint {
  return {
    brand,
    source: "Fixture sintetis",
    publishedDate,
    sellPerGram: buybackPerGram + 300_000,
    buybackPerGram,
    fetchedAt: `${publishedDate}T03:00:00.000Z`,
  };
}

function manual(
  brand: string,
  buybackPerGram: number,
  publishedDate = today,
): ManualGoldPrice {
  return {
    id: `manual-${brand}`,
    brand,
    publishedDate,
    buybackPerGram,
    createdAt: `${publishedDate}T03:00:00.000Z`,
    updatedAt: `${publishedDate}T03:00:00.000Z`,
    revision: 1,
  };
}

function references(
  points: readonly GoldPricePoint[],
  manuals: readonly ManualGoldPrice[] = [],
) {
  return resolveGoldPriceReferences(points, manuals);
}

it("derives the AC19 estimate and AC20 potential gain from the weighted cost", () => {
  const purchases = [
    buy("b2", "ANTAM", 2, 1_500_000),
    buy("b3", "ANTAM", 3, 2_000_000),
  ];
  const costs = goldCostBasis([], purchases);
  const valued = goldValuation(
    costs,
    references([point("ANTAM", 2_204_000)]),
    today,
  );
  expect(valued.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 50_000,
    costBasis: 9_000_000,
    averageCostPerGram: 1_800_000,
    estimate: 11_020_000,
    potential: 2_020_000,
    potentialPercent: 22.44,
    realizedGain: 0,
  });
  expect(valued).toMatchObject({
    totalEstimate: 11_020_000,
    totalCostBasis: 9_000_000,
    totalAverageCostPerGram: 1_800_000,
    totalPotential: 2_020_000,
    totalPotentialPercent: 22.44,
    coverage: "complete",
    pricedBrandCount: 1,
    heldBrandCount: 1,
    hasOldPrice: false,
    hasStalePrice: false,
  });

  const afterSale = goldCostBasis(
    [],
    [...purchases, sell("s1", "ANTAM", 1, 2_100_000)],
  );
  const cheaper = goldValuation(
    afterSale,
    references([point("ANTAM", 1_700_000)]),
    today,
  );
  expect(cheaper.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 40_000,
    costBasis: 7_200_000,
    estimate: 6_800_000,
    potential: -400_000,
    potentialPercent: -5.56,
    realizedGain: 300_000,
  });
  expect(cheaper.totalPotential).toBe(-400_000);
  expect(cheaper.totalRealizedGain).toBe(300_000);
});

it("keeps grams visible and marks partial coverage until both brands are priced", () => {
  const costs = goldCostBasis(
    [opening("UBS", 1, 2_000_000)],
    [buy("b", "ANTAM", 2, 1_500_000)],
  );
  const automatic = [point("ANTAM", 2_200_000)];
  const before = goldValuation(costs, references(automatic), today);
  expect(before).toMatchObject({
    coverage: "partial",
    heldBrandCount: 2,
    pricedBrandCount: 1,
    missingBrands: ["UBS"],
    totalEstimate: 4_400_000,
    totalCostBasis: 5_000_000,
    totalPotential: null,
    totalPotentialPercent: null,
  });
  expect(before.byBrand.get("UBS")).toMatchObject({
    weightUnits: 10_000,
    estimate: null,
    costBasis: 2_000_000,
  });

  const withManual = goldValuation(
    costs,
    references(automatic, [manual("UBS", 2_100_000)]),
    today,
  );
  expect(withManual).toMatchObject({
    coverage: "complete",
    pricedBrandCount: 2,
    missingBrands: [],
    totalEstimate: 6_500_000,
    totalPotential: 1_500_000,
  });
  expect(withManual.byBrand.get("UBS")?.price?.kind).toBe("manual");

  const automaticWins = goldValuation(
    costs,
    references(
      [...automatic, point("UBS", 2_150_000)],
      [manual("UBS", 2_100_000)],
    ),
    today,
  );
  expect(automaticWins).toMatchObject({
    coverage: "complete",
    totalEstimate: 6_550_000,
    totalPotential: 1_550_000,
  });
  expect(automaticWins.byBrand.get("UBS")?.price).toMatchObject({
    kind: "automatic",
    reason: "automatic-same-date",
    buybackPerGram: 2_150_000,
  });
  expect(costs).toEqual(
    goldCostBasis(
      [opening("UBS", 1, 2_000_000)],
      [buy("b", "ANTAM", 2, 1_500_000)],
    ),
  );
});

it("retains holdings without a price and avoids a fabricated estimate", () => {
  const valued = goldValuationFromLedger(
    [opening("ANTAM", 1, 2_000_000)],
    [],
    new Map(),
    today,
  );
  expect(valued).toMatchObject({
    coverage: "partial",
    pricedBrandCount: 0,
    missingBrands: ["ANTAM"],
    totalWeightUnits: 10_000,
    totalEstimate: null,
    totalCostBasis: 2_000_000,
    totalPotential: null,
    priceDateRange: null,
    datesMixed: false,
  });
  expect(valued.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 10_000,
    estimate: null,
    price: null,
  });

  const empty = goldValuation(goldCostBasis([], []), new Map(), today);
  expect(empty).toMatchObject({
    coverage: "empty",
    heldBrandCount: 0,
    totalWeightUnits: 0,
    totalEstimate: null,
  });
});

it("reports mixed dates, old prices and staleness after three days", () => {
  const costs = goldCostBasis(
    [opening("ANTAM", 1, 2_000_000), opening("UBS", 1, 2_000_000)],
    [],
  );
  const valued = goldValuation(
    costs,
    references([
      point("ANTAM", 2_200_000, "2026-12-14"),
      point("UBS", 2_100_000, "2026-12-18"),
    ]),
    today,
  );
  expect(valued).toMatchObject({
    coverage: "complete",
    priceDateRange: { start: "2026-12-14", end: "2026-12-18" },
    datesMixed: true,
    hasOldPrice: true,
    hasStalePrice: true,
  });
  expect(valued.byBrand.get("ANTAM")).toMatchObject({
    priceStale: true,
    priceIsToday: false,
  });
  expect(valued.byBrand.get("UBS")).toMatchObject({
    priceStale: false,
    priceIsToday: true,
  });

  const boundary = goldValuation(
    goldCostBasis([opening("ANTAM", 1, 2_000_000)], []),
    references([point("ANTAM", 2_200_000, "2026-12-15")]),
    today,
  );
  expect(boundary.hasStalePrice).toBe(false);
  expect(boundary.hasOldPrice).toBe(true);
});

it("handles AC23 unknown history, a fresh basis, and a known zero basis", () => {
  const costs = goldCostBasis(
    [opening("ANTAM", 1, null)],
    [
      sell("s1", "ANTAM", 1, 2_100_000),
      buy("b", "ANTAM", 2, 1_500_000, "2026-12-11"),
    ],
  );
  const valued = goldValuation(
    costs,
    references([point("ANTAM", 1_700_000)]),
    today,
  );
  expect(valued.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 20_000,
    costBasis: 3_000_000,
    estimate: 3_400_000,
    potential: 400_000,
    potentialPercent: 13.33,
    realizedGain: null,
  });
  expect(valued.totalRealizedGain).toBeNull();
  expect(valued.totalPotential).toBe(400_000);

  const zero = goldValuation(
    goldCostBasis([opening("UBS", 2, 0)], []),
    references([point("UBS", 1_000_000)]),
    today,
  );
  expect(zero.byBrand.get("UBS")).toMatchObject({
    costBasis: 0,
    estimate: 2_000_000,
    potential: 2_000_000,
    potentialPercent: null,
  });

  const partialUnknown = goldValuation(
    goldCostBasis([opening("UBS", 2, null)], []),
    references([point("UBS", 1_000_000)]),
    today,
  );
  expect(partialUnknown.byBrand.get("UBS")).toMatchObject({
    costBasis: null,
    estimate: 2_000_000,
    potential: null,
    potentialPercent: null,
  });
  expect(partialUnknown.totalEstimate).toBe(2_000_000);
  expect(partialUnknown.totalPotential).toBeNull();
});

it("keeps valid estimates when a brand or aggregate average cost overflows", () => {
  const costs = goldCostBasis(
    [
      {
        brand: "ANTAM",
        weightUnits: 1,
        openingCost: 1_000_000_000_000,
      },
      { brand: "UBS", weightUnits: 10_000, openingCost: 2_000_000 },
    ],
    [],
  );
  const valued = goldValuation(
    costs,
    references([point("UBS", 2_100_000)]),
    today,
  );
  expect(valued.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 1,
    costBasis: 1_000_000_000_000,
    averageCostPerGram: null,
    averageCostUnavailable: true,
    estimate: null,
  });
  expect(valued.byBrand.get("UBS")).toMatchObject({
    weightUnits: 10_000,
    averageCostPerGram: 2_000_000,
    averageCostUnavailable: false,
    estimate: 2_100_000,
    potential: 100_000,
    potentialPercent: 5,
  });
  expect(valued.totalWeightUnits).toBe(10_001);
  expect(valued.totalAverageCostPerGram).not.toBeNull();
  expect(valued.totalAverageCostUnavailable).toBe(false);
  expect(valued.totalPotential).toBeNull();

  const aggregate = goldValuation(
    goldCostBasis(
      [
        {
          brand: "ANTAM",
          weightUnits: 1,
          openingCost: 1_000_000_000_000,
        },
        {
          brand: "UBS",
          weightUnits: 1,
          openingCost: 1_000_000_000_000,
        },
      ],
      [],
    ),
    references([point("ANTAM", 2_100_000), point("UBS", 2_100_000)]),
    today,
  );
  expect(aggregate.totalWeightUnits).toBe(2);
  expect(aggregate.totalAverageCostPerGram).toBeNull();
  expect(aggregate.totalAverageCostUnavailable).toBe(true);
  expect(aggregate.byBrand.get("ANTAM")?.estimate).toBe(210);
  expect(aggregate.byBrand.get("UBS")?.estimate).toBe(210);
});

it("keeps grams and estimates when the total cost basis overflows", () => {
  const costs = goldCostBasis(
    [
      {
        brand: "ANTAM",
        weightUnits: 10_000,
        openingCost: 5_000_000_000_000_000,
      },
      {
        brand: "UBS",
        weightUnits: 10_000,
        openingCost: 5_000_000_000_000_000,
      },
    ],
    [],
  );
  const valued = goldValuation(
    costs,
    references([point("ANTAM", 2_100_000), point("UBS", 2_100_000)]),
    today,
  );
  expect(valued.totalWeightUnits).toBe(20_000);
  expect(valued.totalEstimate).toBe(4_200_000);
  expect(valued.totalCostBasis).toBeNull();
  expect(valued.totalCostBasisUnavailable).toBe(true);
  expect(valued.totalAverageCostPerGram).toBeNull();
  expect(valued.totalAverageCostUnavailable).toBe(true);
  expect(valued.totalPotential).toBeNull();
  expect(valued.totalPotentialPercent).toBeNull();
  expect(valued.byBrand.get("ANTAM")).toMatchObject({
    costBasis: 5_000_000_000_000_000,
    costBasisUnavailable: false,
    estimate: 2_100_000,
    potential: -4_999_999_997_900_000,
  });
  expect(valued.byBrand.get("UBS")?.estimate).toBe(2_100_000);
});

it("keeps valid holdings when total realized gain overflows", () => {
  const costs = goldCostBasis(
    [
      {
        brand: "ANTAM",
        weightUnits: 10_000,
        openingCost: 5_000_000_000_000_000,
      },
      {
        brand: "UBS",
        weightUnits: 10_000,
        openingCost: 5_000_000_000_000_000,
      },
      { brand: "Galeri 24", weightUnits: 10_000, openingCost: 2_000_000 },
    ],
    [sell("sa", "ANTAM", 1, 2_100_000), sell("su", "UBS", 1, 2_100_000)],
  );
  const valued = goldValuation(
    costs,
    references([point("Galeri 24", 2_100_000)]),
    today,
  );
  expect(valued.totalWeightUnits).toBe(10_000);
  expect(valued.totalEstimate).toBe(2_100_000);
  expect(valued.totalCostBasis).toBe(2_000_000);
  expect(valued.totalPotential).toBe(100_000);
  expect(valued.totalPotentialPercent).toBe(5);
  expect(valued.totalRealizedGain).toBeNull();
  expect(valued.totalRealizedGainUnavailable).toBe(true);
  expect(valued.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 0,
    realizedGain: -4_999_999_997_900_000,
    realizedGainUnavailable: false,
  });
  expect(valued.byBrand.get("UBS")).toMatchObject({
    weightUnits: 0,
    realizedGain: -4_999_999_997_900_000,
    realizedGainUnavailable: false,
  });
  expect(valued.byBrand.get("Galeri 24")).toMatchObject({
    weightUnits: 10_000,
    estimate: 2_100_000,
    potential: 100_000,
    realizedGain: 0,
    realizedGainUnavailable: false,
  });
});

it("rounds each brand once to Rupiah and guards total overflow", () => {
  const costs = goldCostBasis(
    [
      { brand: "ANTAM", weightUnits: 1, openingCost: 1 },
      { brand: "UBS", weightUnits: 1, openingCost: 1 },
    ],
    [],
  );
  const valued = goldValuation(
    costs,
    references([point("ANTAM", 2_005_000), point("UBS", 2_005_000)]),
    today,
  );
  expect(valued.byBrand.get("ANTAM")?.estimate).toBe(201);
  expect(valued.totalEstimate).toBe(402);
  expect(valued.totalPotential).toBe(400);

  const huge = goldCostBasis(
    [opening("ANTAM", 1, 1), opening("UBS", 1, 1)],
    [],
  );
  const guarded = goldValuation(
    huge,
    references([
      point("ANTAM", 8_000_000_000_000_000),
      point("UBS", 8_000_000_000_000_000),
    ]),
    today,
  );
  expect(guarded.byBrand.get("ANTAM")?.estimate).toBe(8_000_000_000_000_000);
  expect(guarded.byBrand.get("UBS")?.estimate).toBe(8_000_000_000_000_000);
  expect(guarded.totalEstimate).toBeNull();
  expect(guarded.totalEstimateOverflow).toBe(true);
  expect(guarded.totalPotential).toBeNull();
});

it("keeps other brands when one estimate rounds to zero or overflows", () => {
  const costs = goldCostBasis(
    [opening("ANTAM", 0.0001, 1), opening("UBS", 1, 2_000_000)],
    [],
  );
  const valued = goldValuation(
    costs,
    references([point("ANTAM", 2_000), point("UBS", 2_100_000)]),
    today,
  );
  expect(valued.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 1,
    estimate: null,
    estimateUnavailable: true,
    potential: null,
    potentialPercent: null,
  });
  expect(valued.byBrand.get("UBS")).toMatchObject({
    weightUnits: 10_000,
    estimate: 2_100_000,
    estimateUnavailable: false,
    potential: 100_000,
    potentialPercent: 5,
  });
  expect(valued).toMatchObject({
    coverage: "partial",
    heldBrandCount: 2,
    pricedBrandCount: 1,
    missingBrands: [],
    estimateUnavailableBrands: ["ANTAM"],
    totalEstimate: 2_100_000,
    totalCostBasis: 2_000_001,
    totalPotential: null,
    totalPotentialPercent: null,
  });

  const overflow = goldValuation(
    goldCostBasis(
      [
        {
          brand: "ANTAM",
          weightUnits: 9_000_000_000_000_000,
          openingCost: 1,
        },
        opening("UBS", 1, 2_000_000),
      ],
      [],
    ),
    references([
      point("ANTAM", 9_000_000_000_000_000),
      point("UBS", 2_100_000),
    ]),
    today,
  );
  expect(overflow.byBrand.get("ANTAM")).toMatchObject({
    estimate: null,
    estimateUnavailable: true,
    potential: null,
  });
  expect(overflow.byBrand.get("UBS")?.estimate).toBe(2_100_000);
  expect(overflow).toMatchObject({
    coverage: "partial",
    pricedBrandCount: 1,
    estimateUnavailableBrands: ["ANTAM"],
    totalEstimate: 2_100_000,
    totalPotential: null,
  });
});
