import { addCalendarDays } from "../domain/calendar";
import { goldTransactionAmount } from "../domain/gold";
import {
  goldAverageCostPerGram,
  goldCostBasis,
  type GoldCostOpening,
  type GoldCostSummary,
  type GoldCostTransaction,
} from "../domain/gold-valuation";
import { rupiahFromBigInt, sumRupiah } from "../domain/money";
import type { GoldPriceReference } from "./price-reference";

export const GOLD_PRICE_STALE_DAYS = 3;

export type GoldValuationCoverage = "empty" | "partial" | "complete";

export interface GoldBrandValuation {
  brand: string;
  weightUnits: number;
  costBasis: number | null;
  costBasisUnavailable: boolean;
  averageCostPerGram: number | null;
  averageCostUnavailable: boolean;
  estimate: number | null;
  estimateUnavailable: boolean;
  potential: number | null;
  potentialPercent: number | null;
  realizedGain: number | null;
  realizedGainUnavailable: boolean;
  price: GoldPriceReference | null;
  priceStale: boolean;
  priceIsToday: boolean;
}

export interface GoldValuation {
  byBrand: Map<string, GoldBrandValuation>;
  totalWeightUnits: number;
  totalEstimate: number | null;
  totalEstimateOverflow: boolean;
  totalCostBasis: number | null;
  totalCostBasisUnavailable: boolean;
  totalAverageCostPerGram: number | null;
  totalAverageCostUnavailable: boolean;
  totalPotential: number | null;
  totalPotentialPercent: number | null;
  totalRealizedGain: number | null;
  totalRealizedGainUnavailable: boolean;
  heldBrandCount: number;
  pricedBrandCount: number;
  missingBrands: string[];
  estimateUnavailableBrands: string[];
  coverage: GoldValuationCoverage;
  priceDateRange: { start: string; end: string } | null;
  datesMixed: boolean;
  hasOldPrice: boolean;
  hasStalePrice: boolean;
}

export function goldEstimateUnavailable(valuation: GoldValuation): boolean {
  return (
    valuation.totalEstimate === null &&
    (valuation.totalEstimateOverflow ||
      valuation.estimateUnavailableBrands.length > 0)
  );
}

function subtractRupiah(value: number, subtracted: number): number {
  return rupiahFromBigInt(BigInt(value) - BigInt(subtracted));
}

function percentOf(potential: number, costBasis: number): number | null {
  if (costBasis <= 0) return null;
  const scaled = BigInt(potential) * 10_000n;
  const magnitude = scaled < 0n ? -scaled : scaled;
  const rounded = (magnitude + BigInt(costBasis) / 2n) / BigInt(costBasis);
  return Number(scaled < 0n ? -rounded : rounded) / 100;
}

function isStale(publishedDate: string, today: string): boolean {
  return addCalendarDays(publishedDate, GOLD_PRICE_STALE_DAYS) < today;
}

/**
 * Combines the running cost basis with the selected buyback reference. Each
 * brand estimate is rounded once, and portfolio totals only expose profit when
 * every positive holding has both a price and a known cost basis.
 */
export function goldValuation(
  costs: GoldCostSummary,
  references: ReadonlyMap<string, GoldPriceReference>,
  today: string,
): GoldValuation {
  const byBrand = new Map<string, GoldBrandValuation>();
  const held: GoldBrandValuation[] = [];
  const missingBrands: string[] = [];
  const estimateUnavailableBrands: string[] = [];
  let pricedBrandCount = 0;
  let hasOldPrice = false;
  let hasStalePrice = false;
  const priceDates: string[] = [];

  for (const cost of [...costs.byBrand.values()].sort((a, b) =>
    a.brand.localeCompare(b.brand, "id-ID"),
  )) {
    const heldPositive = cost.weightUnits > 0;
    const price = heldPositive ? (references.get(cost.brand) ?? null) : null;
    let estimate: number | null = null;
    let estimateUnavailable = false;
    if (heldPositive && price) {
      try {
        estimate = goldTransactionAmount(
          cost.weightUnits,
          price.buybackPerGram,
        );
      } catch {
        estimateUnavailable = true;
      }
    }
    const potential =
      estimate !== null && cost.costBasis !== null
        ? subtractRupiah(estimate, cost.costBasis)
        : null;
    const row: GoldBrandValuation = {
      brand: cost.brand,
      weightUnits: cost.weightUnits,
      costBasis: cost.costBasis,
      costBasisUnavailable: cost.costBasisUnavailable,
      averageCostPerGram: cost.averageCostPerGram,
      averageCostUnavailable: cost.averageCostUnavailable,
      estimate,
      estimateUnavailable,
      potential,
      potentialPercent:
        potential !== null && cost.costBasis !== null
          ? percentOf(potential, cost.costBasis)
          : null,
      realizedGain: cost.realizedGain,
      realizedGainUnavailable: cost.realizedGainUnavailable,
      price,
      priceStale: price ? isStale(price.publishedDate, today) : false,
      priceIsToday: price ? price.publishedDate === today : false,
    };
    byBrand.set(cost.brand, row);
    if (!heldPositive) continue;
    held.push(row);
    if (!price) {
      missingBrands.push(cost.brand);
      continue;
    }
    if (price.publishedDate < today) hasOldPrice = true;
    if (row.priceStale) hasStalePrice = true;
    priceDates.push(price.publishedDate);
    if (estimateUnavailable) {
      estimateUnavailableBrands.push(cost.brand);
      continue;
    }
    pricedBrandCount++;
  }
  const sortedDates = priceDates.toSorted();
  const priceStart = sortedDates[0] ?? null;
  const priceEnd = sortedDates.at(-1) ?? null;

  const heldBrandCount = held.length;
  const coverage: GoldValuationCoverage =
    heldBrandCount === 0
      ? "empty"
      : pricedBrandCount === heldBrandCount
        ? "complete"
        : "partial";
  const priced = held.filter(
    (row): row is GoldBrandValuation & { estimate: number } =>
      row.estimate !== null,
  );
  let totalEstimate: number | null = null;
  if (priced.length > 0) {
    try {
      totalEstimate = sumRupiah(priced.map((row) => row.estimate));
    } catch {
      totalEstimate = null;
    }
  }
  const totalPotential =
    totalEstimate !== null &&
    costs.totalCostBasis !== null &&
    priced.length === heldBrandCount
      ? subtractRupiah(totalEstimate, costs.totalCostBasis)
      : null;
  const totalEstimateOverflow = totalEstimate === null && priced.length > 0;
  let totalAverageCostPerGram: number | null = null;
  let totalAverageCostUnavailable = false;
  if (costs.totalCostBasis !== null) {
    try {
      totalAverageCostPerGram = goldAverageCostPerGram(
        costs.totalCostBasis,
        costs.totalWeightUnits,
      );
    } catch {
      totalAverageCostUnavailable = true;
    }
  } else if (costs.totalCostBasisUnavailable) {
    totalAverageCostUnavailable = true;
  }
  return {
    byBrand,
    totalWeightUnits: costs.totalWeightUnits,
    totalEstimate,
    totalEstimateOverflow,
    totalCostBasis: costs.totalCostBasis,
    totalCostBasisUnavailable: costs.totalCostBasisUnavailable,
    totalAverageCostPerGram,
    totalAverageCostUnavailable,
    totalPotential,
    totalPotentialPercent:
      totalPotential !== null && costs.totalCostBasis !== null
        ? percentOf(totalPotential, costs.totalCostBasis)
        : null,
    totalRealizedGain: costs.totalRealizedGain,
    totalRealizedGainUnavailable: costs.totalRealizedGainUnavailable,
    heldBrandCount,
    pricedBrandCount,
    missingBrands,
    estimateUnavailableBrands,
    coverage,
    priceDateRange:
      priceStart !== null && priceEnd !== null
        ? { start: priceStart, end: priceEnd }
        : null,
    datesMixed: priceStart !== null && priceStart !== priceEnd,
    hasOldPrice,
    hasStalePrice,
  };
}

export function goldValuationFromLedger(
  openings: readonly GoldCostOpening[],
  transactions: readonly GoldCostTransaction[],
  references: ReadonlyMap<string, GoldPriceReference>,
  today: string,
): GoldValuation {
  return goldValuation(
    goldCostBasis(openings, transactions),
    references,
    today,
  );
}
