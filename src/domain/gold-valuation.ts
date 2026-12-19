import { nonnegativeRupiah, rupiahFromBigInt } from "./money";

const UNITS_PER_GRAM = 10_000n;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

export interface GoldCostOpening {
  brand: string;
  weightUnits: number;
  openingCost: number | null;
}

export interface GoldCostTransaction {
  id: string;
  date: string;
  createdAt: string;
  kind: "gold_buy" | "gold_sell";
  amount: number;
  gold: { brand: string; weightUnits: number };
}

export interface GoldBrandCost {
  brand: string;
  weightUnits: number;
  costBasis: number | null;
  costBasisUnavailable: boolean;
  averageCostPerGram: number | null;
  averageCostUnavailable: boolean;
  realizedGain: number | null;
  realizedGainUnavailable: boolean;
}

export interface GoldCostSummary {
  byBrand: Map<string, GoldBrandCost>;
  totalWeightUnits: number;
  totalCostBasis: number | null;
  totalCostBasisUnavailable: boolean;
  totalRealizedGain: number | null;
  totalRealizedGainUnavailable: boolean;
}

interface BrandState {
  units: bigint;
  basis: bigint | null;
  realized: bigint;
  realizedUnknown: boolean;
}

function safeUnits(value: number, positive: boolean): bigint {
  const units = BigInt(value);
  if (!Number.isSafeInteger(value) || (positive ? units <= 0n : units < 0n)) {
    throw new RangeError("Unit berat tidak valid.");
  }
  return units;
}

function safeMoney(value: number, positive: boolean): bigint {
  const amount = BigInt(value);
  if (!Number.isSafeInteger(value) || (positive ? amount <= 0n : amount < 0n)) {
    throw new RangeError("Nominal Rupiah tidak valid.");
  }
  return amount;
}

function halfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

/** Cost allocated to a sale, rounded half up once at full precision. */
export function goldCostAllocation(
  costBasis: number,
  soldUnits: number,
  unitsBeforeSale: number,
): number {
  const basis = safeMoney(costBasis, false);
  const sold = safeUnits(soldUnits, true);
  const before = safeUnits(unitsBeforeSale, true);
  if (sold > before) throw new RangeError("Berat jual melebihi saldo.");
  if (sold === before) return costBasis;
  return nonnegativeRupiah(rupiahFromBigInt(halfUp(basis * sold, before)));
}

function averageFromBigInt(basis: bigint, units: bigint): number | null {
  if (units === 0n) return null;
  return rupiahFromBigInt(halfUp(basis * UNITS_PER_GRAM, units));
}

/** Display-only weighted average, rounded half up to whole Rupiah. */
export function goldAverageCostPerGram(
  costBasis: number,
  weightUnits: number,
): number | null {
  return averageFromBigInt(
    safeMoney(costBasis, false),
    safeUnits(weightUnits, false),
  );
}

/**
 * Recomputes the running cost basis per brand in the same order as the gold
 * ledger: openings first, then sales and purchases by date, creation time and
 * ID. A missing opening cost keeps the basis unknown until the brand is sold
 * out; a later purchase then starts a fresh, known basis.
 */
export function goldCostBasis(
  openings: readonly GoldCostOpening[],
  transactions: readonly GoldCostTransaction[],
): GoldCostSummary {
  const states = new Map<string, BrandState>();
  for (const opening of openings) {
    if (states.has(opening.brand)) {
      throw new RangeError("Saldo awal merek duplikat.");
    }
    states.set(opening.brand, {
      units: safeUnits(opening.weightUnits, true),
      basis:
        opening.openingCost === null
          ? null
          : safeMoney(opening.openingCost, false),
      realized: 0n,
      realizedUnknown: false,
    });
  }
  const ordered = transactions.toSorted(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
  for (const row of ordered) {
    const state = states.get(row.gold.brand) ?? {
      units: 0n,
      basis: 0n,
      realized: 0n,
      realizedUnknown: false,
    };
    const weight = safeUnits(row.gold.weightUnits, true);
    const amount = safeMoney(row.amount, true);
    if (row.kind === "gold_buy") {
      state.units += weight;
      if (state.basis !== null) state.basis += amount;
    } else {
      if (weight > state.units) throw new RangeError("Saldo gram negatif.");
      const remaining = state.units - weight;
      if (state.basis === null) {
        state.realizedUnknown = true;
        if (remaining === 0n) state.basis = 0n;
      } else {
        const allocated =
          remaining === 0n
            ? state.basis
            : halfUp(state.basis * weight, state.units);
        state.basis -= allocated;
        state.realized += amount - allocated;
      }
      state.units = remaining;
    }
    states.set(row.gold.brand, state);
  }

  const byBrand = new Map<string, GoldBrandCost>();
  let totalUnits = 0n;
  let totalBasis = 0n;
  let totalRealized = 0n;
  let basisUnknown = false;
  let realizedUnknown = false;
  for (const [brand, state] of states) {
    totalUnits += state.units;
    if (state.basis === null) basisUnknown = true;
    else totalBasis += state.basis;
    if (state.realizedUnknown) realizedUnknown = true;
    totalRealized += state.realized;
    let costBasis: number | null = null;
    let costBasisUnavailable = false;
    if (state.basis !== null) {
      try {
        costBasis = rupiahFromBigInt(state.basis);
      } catch {
        costBasisUnavailable = true;
      }
    }
    let averageCostPerGram: number | null = null;
    let averageCostUnavailable = false;
    if (state.basis !== null) {
      try {
        averageCostPerGram = averageFromBigInt(state.basis, state.units);
      } catch {
        averageCostUnavailable = true;
      }
    }
    let realizedGain: number | null = null;
    let realizedGainUnavailable = false;
    if (!state.realizedUnknown) {
      try {
        realizedGain = rupiahFromBigInt(state.realized);
      } catch {
        realizedGainUnavailable = true;
      }
    }
    byBrand.set(brand, {
      brand,
      weightUnits: Number(state.units),
      costBasis,
      costBasisUnavailable,
      averageCostPerGram,
      averageCostUnavailable,
      realizedGain,
      realizedGainUnavailable,
    });
  }
  if (totalUnits > MAX_SAFE) throw new RangeError("Total gram tidak aman.");
  let totalCostBasis: number | null = null;
  let totalCostBasisUnavailable = false;
  if (!basisUnknown) {
    try {
      totalCostBasis = rupiahFromBigInt(totalBasis);
    } catch {
      totalCostBasisUnavailable = true;
    }
  }
  let totalRealizedGain: number | null = null;
  let totalRealizedGainUnavailable = false;
  if (!realizedUnknown) {
    try {
      totalRealizedGain = rupiahFromBigInt(totalRealized);
    } catch {
      totalRealizedGainUnavailable = true;
    }
  }
  return {
    byBrand,
    totalWeightUnits: Number(totalUnits),
    totalCostBasis,
    totalCostBasisUnavailable,
    totalRealizedGain,
    totalRealizedGainUnavailable,
  };
}
