// @vitest-environment node
import { expect, it } from "vitest";
import {
  goldAverageCostPerGram,
  goldCostAllocation,
  goldCostBasis,
  type GoldCostOpening,
  type GoldCostTransaction,
} from "./gold-valuation";

const grams = (value: number) => value * 10_000;

function buy(
  id: string,
  brand: string,
  weightGrams: number,
  pricePerGram: number,
  date = "2026-12-01",
  createdAt = "2026-12-01T03:00:00.000Z",
): GoldCostTransaction {
  return {
    id,
    date,
    createdAt,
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
  date = "2026-12-02",
  createdAt = "2026-12-02T03:00:00.000Z",
): GoldCostTransaction {
  return {
    id,
    date,
    createdAt,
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

it("reconciles the AC19 weighted cost and AC20 realized gain per brand", () => {
  const purchases = [
    buy("buy-2", "ANTAM", 2, 1_500_000),
    buy("buy-3", "ANTAM", 3, 2_000_000),
  ];
  const before = goldCostBasis([], purchases);
  expect(before.byBrand.get("ANTAM")).toEqual({
    brand: "ANTAM",
    weightUnits: 50_000,
    costBasis: 9_000_000,
    costBasisUnavailable: false,
    averageCostPerGram: 1_800_000,
    averageCostUnavailable: false,
    realizedGain: 0,
    realizedGainUnavailable: false,
  });
  expect(before.totalCostBasis).toBe(9_000_000);

  const after = goldCostBasis(
    [],
    [...purchases, sell("sell-1", "ANTAM", 1, 2_100_000)],
  );
  expect(after.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 40_000,
    costBasis: 7_200_000,
    averageCostPerGram: 1_800_000,
    realizedGain: 300_000,
  });
  expect(after.totalRealizedGain).toBe(300_000);
});

it("allocates the whole remaining basis when selling out and keeps losses", () => {
  const rows = [
    buy("buy", "UBS", 2, 1_500_000),
    sell("sell", "UBS", 2, 1_400_000),
  ];
  const result = goldCostBasis([], rows);
  expect(result.byBrand.get("UBS")).toMatchObject({
    weightUnits: 0,
    costBasis: 0,
    averageCostPerGram: null,
    realizedGain: -200_000,
  });
});

it("rounds each allocation half up once and never allocates more than the basis", () => {
  const rows = [
    {
      ...sell("s1", "Kustom", 0.0001, 10_000),
      amount: 1,
      gold: { brand: "Kustom", weightUnits: 1 },
    },
    {
      ...sell("s2", "Kustom", 0.0001, 10_000),
      amount: 1,
      gold: { brand: "Kustom", weightUnits: 1 },
    },
    {
      ...sell("s3", "Kustom", 0.0001, 10_000),
      amount: 1,
      gold: { brand: "Kustom", weightUnits: 1 },
    },
  ];
  const result = goldCostBasis(
    [{ brand: "Kustom", weightUnits: 3, openingCost: 100 }],
    rows,
  );
  expect(result.byBrand.get("Kustom")).toMatchObject({
    costBasis: 0,
    realizedGain: -97,
  });
  expect(goldCostAllocation(100, 1, 3)).toBe(33);
  expect(goldCostAllocation(67, 1, 2)).toBe(34);
  expect(goldCostAllocation(100, 3, 3)).toBe(100);
});

it("keeps unknown opening costs unknown until the stock is sold out", () => {
  const unknown = opening("ANTAM", 1, null);
  const soldOut = goldCostBasis([unknown], [sell("s1", "ANTAM", 1, 2_100_000)]);
  expect(soldOut.byBrand.get("ANTAM")).toEqual({
    brand: "ANTAM",
    weightUnits: 0,
    costBasis: 0,
    costBasisUnavailable: false,
    averageCostPerGram: null,
    averageCostUnavailable: false,
    realizedGain: null,
    realizedGainUnavailable: false,
  });

  const restarted = goldCostBasis(
    [unknown],
    [
      sell("s1", "ANTAM", 1, 2_100_000),
      buy(
        "b1",
        "ANTAM",
        2,
        1_500_000,
        "2026-12-03",
        "2026-12-03T03:00:00.000Z",
      ),
    ],
  );
  expect(restarted.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 20_000,
    costBasis: 3_000_000,
    averageCostPerGram: 1_500_000,
    realizedGain: null,
  });

  const partial = goldCostBasis(
    [opening("UBS", 2, null)],
    [sell("s2", "UBS", 1, 2_100_000)],
  );
  expect(partial.byBrand.get("UBS")).toMatchObject({
    weightUnits: 10_000,
    costBasis: null,
    averageCostPerGram: null,
    realizedGain: null,
  });
});

it("distinguishes a known zero basis from an unknown basis", () => {
  const result = goldCostBasis(
    [opening("Galeri 24", 2, 0)],
    [sell("s", "Galeri 24", 1, 250_000)],
  );
  expect(result.byBrand.get("Galeri 24")).toEqual({
    brand: "Galeri 24",
    weightUnits: 10_000,
    costBasis: 0,
    costBasisUnavailable: false,
    averageCostPerGram: 0,
    averageCostUnavailable: false,
    realizedGain: 250_000,
    realizedGainUnavailable: false,
  });
});

it("rounds the display-only average half up without using it for allocation", () => {
  expect(goldAverageCostPerGram(9_000_000, 50_000)).toBe(1_800_000);
  expect(goldAverageCostPerGram(100, 3)).toBe(333_333);
  expect(goldAverageCostPerGram(0, 10_000)).toBe(0);
  expect(goldAverageCostPerGram(100, 0)).toBeNull();
});

it("aggregates brands and hides incomplete portfolio totals", () => {
  const complete = goldCostBasis(
    [opening("ANTAM", 1, 1_000_000)],
    [buy("b", "UBS", 1, 2_000_000)],
  );
  expect(complete.totalWeightUnits).toBe(20_000);
  expect(complete.totalCostBasis).toBe(3_000_000);
  expect(complete.totalRealizedGain).toBe(0);

  const partial = goldCostBasis(
    [opening("ANTAM", 1, null)],
    [buy("b", "UBS", 1, 2_000_000)],
  );
  expect(partial.totalCostBasis).toBeNull();
  expect(partial.totalRealizedGain).toBe(0);
});

it("isolates an overflowed average cost per brand", () => {
  const result = goldCostBasis(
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
  expect(result.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 1,
    costBasis: 1_000_000_000_000,
    averageCostPerGram: null,
    averageCostUnavailable: true,
    realizedGain: 0,
  });
  expect(result.byBrand.get("UBS")).toMatchObject({
    weightUnits: 10_000,
    averageCostPerGram: 2_000_000,
    averageCostUnavailable: false,
  });
  expect(result.totalWeightUnits).toBe(10_001);
  expect(result.totalCostBasis).toBe(1_000_002_000_000);
});

it("isolates cost basis overflow per brand and in the aggregate", () => {
  const hugeBuys: GoldCostTransaction[] = [
    {
      id: "b1",
      date: "2026-12-01",
      createdAt: "2026-12-01T03:00:00.000Z",
      kind: "gold_buy",
      amount: 5_000_000_000_000_000,
      gold: { brand: "ANTAM", weightUnits: 10_000 },
    },
    {
      id: "b2",
      date: "2026-12-02",
      createdAt: "2026-12-02T03:00:00.000Z",
      kind: "gold_buy",
      amount: 5_000_000_000_000_000,
      gold: { brand: "ANTAM", weightUnits: 10_000 },
    },
  ];
  const perBrand = goldCostBasis([], hugeBuys);
  expect(perBrand.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 20_000,
    costBasis: null,
    costBasisUnavailable: true,
    averageCostPerGram: 5_000_000_000_000_000,
    realizedGain: 0,
  });
  expect(perBrand.totalWeightUnits).toBe(20_000);
  expect(perBrand.totalCostBasis).toBeNull();
  expect(perBrand.totalCostBasisUnavailable).toBe(true);

  const aggregate = goldCostBasis(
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
  expect(aggregate.byBrand.get("ANTAM")).toMatchObject({
    costBasis: 5_000_000_000_000_000,
    costBasisUnavailable: false,
  });
  expect(aggregate.byBrand.get("UBS")).toMatchObject({
    costBasis: 5_000_000_000_000_000,
    costBasisUnavailable: false,
  });
  expect(aggregate.totalWeightUnits).toBe(20_000);
  expect(aggregate.totalCostBasis).toBeNull();
  expect(aggregate.totalCostBasisUnavailable).toBe(true);
});

it("isolates realized gain overflow per brand and in the aggregate", () => {
  const aggregate = goldCostBasis(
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
  expect(aggregate.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 0,
    costBasis: 0,
    realizedGain: -4_999_999_997_900_000,
    realizedGainUnavailable: false,
  });
  expect(aggregate.byBrand.get("UBS")).toMatchObject({
    weightUnits: 0,
    costBasis: 0,
    realizedGain: -4_999_999_997_900_000,
    realizedGainUnavailable: false,
  });
  expect(aggregate.byBrand.get("Galeri 24")).toMatchObject({
    weightUnits: 10_000,
    costBasis: 2_000_000,
    realizedGain: 0,
    realizedGainUnavailable: false,
  });
  expect(aggregate.totalWeightUnits).toBe(10_000);
  expect(aggregate.totalCostBasis).toBe(2_000_000);
  expect(aggregate.totalRealizedGain).toBeNull();
  expect(aggregate.totalRealizedGainUnavailable).toBe(true);

  const cycles = [1, 2, 3].flatMap((cycle) => [
    {
      id: `b${cycle}`,
      date: `2026-12-0${cycle * 2 - 1}`,
      createdAt: `2026-12-0${cycle * 2 - 1}T03:00:00.000Z`,
      kind: "gold_buy" as const,
      amount: 5_000_000_000_000_000,
      gold: { brand: "ANTAM", weightUnits: 10_000 },
    },
    {
      id: `s${cycle}`,
      date: `2026-12-0${cycle * 2}`,
      createdAt: `2026-12-0${cycle * 2}T03:00:00.000Z`,
      kind: "gold_sell" as const,
      amount: 1,
      gold: { brand: "ANTAM", weightUnits: 10_000 },
    },
  ]);
  const perBrand = goldCostBasis([], cycles);
  expect(perBrand.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 0,
    costBasis: 0,
    realizedGain: null,
    realizedGainUnavailable: true,
  });
  expect(perBrand.totalRealizedGain).toBeNull();
  expect(perBrand.totalRealizedGainUnavailable).toBe(true);
});

it("uses ledger order and rejects duplicates and historical deficits", () => {
  const result = goldCostBasis(
    [],
    [
      buy("b", "ANTAM", 1, 2_000_000, "2026-12-02", "2026-12-02T03:00:00.000Z"),
      sell(
        "s",
        "ANTAM",
        1,
        2_100_000,
        "2026-12-03",
        "2026-12-03T03:00:00.000Z",
      ),
    ],
  );
  expect(result.byBrand.get("ANTAM")).toMatchObject({
    weightUnits: 0,
    realizedGain: 100_000,
  });
  expect(() =>
    goldCostBasis(
      [],
      [
        sell("s", "ANTAM", 1, 2_100_000, "2026-12-02"),
        buy(
          "b",
          "ANTAM",
          1,
          2_000_000,
          "2026-12-02",
          "2026-12-03T03:00:00.000Z",
        ),
      ],
    ),
  ).toThrow(RangeError);
  expect(() =>
    goldCostBasis(
      [opening("ANTAM", 1, 1_000_000), opening("ANTAM", 1, 1_000_000)],
      [],
    ),
  ).toThrow(RangeError);
});
