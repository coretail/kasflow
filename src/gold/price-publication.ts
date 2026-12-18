import { addCalendarDays, assertCalendarDate } from "../domain/calendar";
import {
  GOLD_PRICE_BRANDS,
  GOLD_PRICE_SCHEMA_VERSION,
  parseGoldPricePoint,
  parseGoldPrices,
  type GoldPriceBrand,
  type GoldPricePoint,
  type GoldPricesFile,
} from "../domain/gold-prices";

export interface MergeGoldPricesInput {
  existing: GoldPricesFile | null;
  observations: readonly unknown[];
  requestedBrands: readonly GoldPriceBrand[];
  today: string;
  generatedAt: string;
  fetchedAt: string;
}

export type GoldPriceMergeOutcome =
  | { status: "updated"; point: GoldPricePoint }
  | { status: "corrected"; point: GoldPricePoint }
  | { status: "stale"; latestPublishedDate: string }
  | { status: "invalid"; reason: string };

export interface MergeGoldPricesResult {
  file: GoldPricesFile;
  outcomes: Partial<Record<GoldPriceBrand, GoldPriceMergeOutcome>>;
  rejected: string[];
}

const RETENTION_CALENDAR_DAYS = 30;
const BRAND_ORDER = new Map(
  GOLD_PRICE_BRANDS.map((brand, index) => [brand, index]),
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGoldBrand(value: unknown): value is GoldPriceBrand {
  return GOLD_PRICE_BRANDS.includes(value as GoldPriceBrand);
}

function describeInvalid(error: unknown): string {
  if (error instanceof RangeError) return error.message;
  return "Data sumber tidak valid.";
}

function pointKey(brand: string, publishedDate: string): string {
  return `${brand}\u0000${publishedDate}`;
}

function samePrice(a: GoldPricePoint, b: GoldPricePoint): boolean {
  return (
    a.brand === b.brand &&
    a.source === b.source &&
    a.publishedDate === b.publishedDate &&
    a.sellPerGram === b.sellPerGram &&
    a.buybackPerGram === b.buybackPerGram
  );
}

function latestDate(points: Iterable<GoldPricePoint>, brand: GoldPriceBrand) {
  let latest: string | null = null;
  for (const point of points) {
    if (point.brand !== brand) continue;
    if (latest === null || point.publishedDate > latest) {
      latest = point.publishedDate;
    }
  }
  return latest;
}

export function latestGoldPriceDate(
  file: GoldPricesFile | null,
  brand: GoldPriceBrand,
): string | null {
  return file ? latestDate(file.prices, brand) : null;
}

/**
 * Validates source rows, merges them by brand and publication date, keeps the
 * latest valid value on stale or corrupt rows, and prunes history to the last
 * 30 Jakarta calendar days while retaining each brand's last valid point.
 */
export function mergeGoldPriceObservations({
  existing,
  observations,
  requestedBrands,
  today,
  generatedAt,
  fetchedAt,
}: MergeGoldPricesInput): MergeGoldPricesResult {
  assertCalendarDate(today);
  const requested = new Set(requestedBrands);
  const points = new Map<string, GoldPricePoint>();
  for (const point of existing?.prices ?? []) {
    points.set(pointKey(point.brand, point.publishedDate), point);
  }

  const candidates = new Map<GoldPriceBrand, Map<string, GoldPricePoint>>();
  const invalidBrands = new Map<GoldPriceBrand, string>();
  const rejected: string[] = [];

  for (const raw of observations) {
    const rawBrand = isRecord(raw) ? raw.brand : undefined;
    const candidateBrand = isGoldBrand(rawBrand) ? rawBrand : null;
    let point: GoldPricePoint;
    try {
      point = parseGoldPricePoint(isRecord(raw) ? { ...raw, fetchedAt } : raw, {
        today,
      });
    } catch (error) {
      const reason = describeInvalid(error);
      if (candidateBrand && requested.has(candidateBrand)) {
        if (!invalidBrands.has(candidateBrand)) {
          invalidBrands.set(candidateBrand, reason);
        }
      } else {
        rejected.push(reason);
      }
      continue;
    }
    if (!requested.has(point.brand)) {
      rejected.push("Merek tidak diminta pada proses ini.");
      continue;
    }

    const brandCandidates =
      candidates.get(point.brand) ?? new Map<string, GoldPricePoint>();
    const previous = brandCandidates.get(point.publishedDate);
    if (previous && !samePrice(previous, point)) {
      if (!invalidBrands.has(point.brand)) {
        invalidBrands.set(
          point.brand,
          "Sumber mengirim duplikat konflik untuk tanggal yang sama.",
        );
      }
      continue;
    }
    brandCandidates.set(point.publishedDate, point);
    candidates.set(point.brand, brandCandidates);
  }

  const outcomes: Partial<Record<GoldPriceBrand, GoldPriceMergeOutcome>> = {};
  for (const brand of requestedBrands) {
    const invalidReason = invalidBrands.get(brand);
    if (invalidReason) {
      outcomes[brand] = { status: "invalid", reason: invalidReason };
      continue;
    }

    const brandCandidates = candidates.get(brand);
    const existingLatest = latestDate(points.values(), brand);
    if (!brandCandidates || brandCandidates.size === 0) {
      continue;
    }

    const accepted = [...brandCandidates.values()]
      .filter(
        (point) =>
          existingLatest === null || point.publishedDate >= existingLatest,
      )
      .sort((a, b) => a.publishedDate.localeCompare(b.publishedDate));
    if (accepted.length === 0) {
      outcomes[brand] = {
        status: "stale",
        latestPublishedDate: existingLatest ?? today,
      };
      continue;
    }

    let outcome: GoldPriceMergeOutcome | null = null;
    for (const point of accepted) {
      const key = pointKey(point.brand, point.publishedDate);
      const replaced = points.has(key);
      points.set(key, point);
      outcome = replaced
        ? { status: "corrected", point }
        : { status: "updated", point };
    }
    if (outcome) outcomes[brand] = outcome;
  }

  const windowStart = addCalendarDays(today, -(RETENTION_CALENDAR_DAYS - 1));
  const kept: GoldPricePoint[] = [];
  for (const brand of GOLD_PRICE_BRANDS) {
    const brandPoints = [...points.values()]
      .filter((point) => point.brand === brand)
      .sort((a, b) => a.publishedDate.localeCompare(b.publishedDate));
    if (brandPoints.length === 0) continue;
    const latest = brandPoints.at(-1)!;
    for (const point of brandPoints) {
      if (point.publishedDate >= windowStart && point.publishedDate <= today) {
        kept.push(point);
      }
    }
    if (latest.publishedDate < windowStart) kept.push(latest);
  }
  kept.sort((a, b) => {
    const brandDifference =
      (BRAND_ORDER.get(a.brand) ?? 0) - (BRAND_ORDER.get(b.brand) ?? 0);
    return brandDifference !== 0
      ? brandDifference
      : a.publishedDate.localeCompare(b.publishedDate);
  });

  const file = parseGoldPrices(
    {
      schemaVersion: GOLD_PRICE_SCHEMA_VERSION,
      generatedAt,
      prices: kept,
    },
    { today },
  );

  return { file, outcomes, rejected };
}
