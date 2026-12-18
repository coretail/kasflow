import type { Entity } from "../data/schema";
import type { GoldPricePoint } from "../domain/gold-prices";

export type ManualGoldPrice = Entity<"goldManualPrices">;

export type GoldPriceReferenceReason =
  | "automatic-only"
  | "manual-only"
  | "automatic-same-date"
  | "automatic-newer"
  | "manual-newer";

export interface GoldPriceReference {
  brand: string;
  kind: "automatic" | "manual";
  reason: GoldPriceReferenceReason;
  buybackPerGram: number;
  sellPerGram: number | null;
  source: string;
  publishedDate: string;
  automatic: GoldPricePoint | null;
  manual: ManualGoldPrice | null;
}

export function latestAutomaticPrices(
  points: readonly GoldPricePoint[],
): Map<string, GoldPricePoint> {
  const latest = new Map<string, GoldPricePoint>();
  for (const point of points) {
    const current = latest.get(point.brand);
    if (
      !current ||
      point.publishedDate > current.publishedDate ||
      (point.publishedDate === current.publishedDate &&
        point.fetchedAt > current.fetchedAt)
    ) {
      latest.set(point.brand, point);
    }
  }
  return latest;
}

/**
 * Manual prices compete with automatic prices by publication date; an
 * automatic price wins when both cover the same date. Transaction prices are
 * never part of this reference.
 */
export function resolveGoldPriceReferences(
  automaticPoints: readonly GoldPricePoint[],
  manualPrices: readonly ManualGoldPrice[],
): Map<string, GoldPriceReference> {
  const automaticByBrand = latestAutomaticPrices(automaticPoints);
  const manualByBrand = new Map(
    manualPrices.map((manual) => [manual.brand, manual]),
  );
  const brands = new Set([...automaticByBrand.keys(), ...manualByBrand.keys()]);
  const references = new Map<string, GoldPriceReference>();
  for (const brand of brands) {
    const automatic = automaticByBrand.get(brand) ?? null;
    const manual = manualByBrand.get(brand) ?? null;
    if (
      automatic &&
      (!manual || automatic.publishedDate >= manual.publishedDate)
    ) {
      references.set(brand, {
        brand,
        kind: "automatic",
        reason: !manual
          ? "automatic-only"
          : automatic.publishedDate === manual.publishedDate
            ? "automatic-same-date"
            : "automatic-newer",
        buybackPerGram: automatic.buybackPerGram,
        sellPerGram: automatic.sellPerGram,
        source: automatic.source,
        publishedDate: automatic.publishedDate,
        automatic,
        manual,
      });
    } else if (manual) {
      references.set(brand, {
        brand,
        kind: "manual",
        reason: automatic ? "manual-newer" : "manual-only",
        buybackPerGram: manual.buybackPerGram,
        sellPerGram: null,
        source: "Manual",
        publishedDate: manual.publishedDate,
        automatic,
        manual,
      });
    }
  }
  return references;
}

/** Provider chart history never includes manual references. */
export function automaticGoldPriceHistory(
  automaticPoints: readonly GoldPricePoint[],
  brand: string,
): GoldPricePoint[] {
  return automaticPoints
    .filter((point) => point.brand === brand)
    .toSorted((a, b) => a.publishedDate.localeCompare(b.publishedDate));
}
