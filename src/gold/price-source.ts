import type { GoldPriceBrand } from "../domain/gold-prices";

export interface GoldPriceQuota {
  limit?: number | null;
  remaining?: number | null;
  used?: number | null;
}

export interface GoldPriceSourceFailure {
  brand: GoldPriceBrand;
  reason: string;
}

export interface GoldPriceSourceResult {
  /** Raw provider rows. They are validated by the service before publication. */
  points: readonly unknown[];
  failures?: readonly GoldPriceSourceFailure[];
  quota?: GoldPriceQuota | null;
}

export interface GoldPriceSourceRequest {
  brands: readonly GoldPriceBrand[];
  now: Date;
}

export interface GoldPriceSourceAdapter {
  readonly id: string;
  fetchPrices(request: GoldPriceSourceRequest): Promise<GoldPriceSourceResult>;
}

/**
 * Deterministic adapter for closed tests and fixture-only operation until a
 * provider grants storage and republication rights.
 */
export function createFixtureGoldPriceAdapter(
  fetchPrices: (
    request: GoldPriceSourceRequest,
  ) => GoldPriceSourceResult | Promise<GoldPriceSourceResult>,
): GoldPriceSourceAdapter {
  return {
    id: "fixture",
    fetchPrices: async (request) => fetchPrices(request),
  };
}
