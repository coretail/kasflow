import type { GoldPriceCacheRepository } from "../data/gold-price-cache";
import { todayInJakarta } from "../domain/calendar";
import {
  parseGoldPricesJson,
  type GoldPricesFile,
} from "../domain/gold-prices";

export const PUBLIC_GOLD_PRICES_PATH = "/gold-prices.json";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const CHECK_SLOTS = [10, 13, 16] as const;
const CHECK_GRACE_MINUTES = 5;

export type GoldPriceRefreshErrorKind =
  "network" | "http" | "invalid" | "storage";

export type GoldPriceRefreshResult =
  | { status: "updated"; file: GoldPricesFile }
  | { status: "stale"; file: GoldPricesFile }
  | { status: "offline" }
  | {
      status: "failed";
      kind: GoldPriceRefreshErrorKind;
      reason: string;
    };

export interface GoldPriceRefreshOptions {
  repository: GoldPriceCacheRepository;
  fetcher?: typeof fetch;
  clock?: () => Date;
  online?: boolean;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Kesalahan tidak diketahui.";
}

function isOnline(override: boolean | undefined): boolean {
  if (override !== undefined) return override;
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

export const PUBLIC_GOLD_PRICES_REQUEST: RequestInit = {
  method: "GET",
  cache: "no-store",
  credentials: "omit",
  headers: { Accept: "application/json" },
  referrerPolicy: "no-referrer",
};

export async function refreshGoldPrices({
  repository,
  fetcher = globalThis.fetch,
  clock = () => new Date(),
  online,
}: GoldPriceRefreshOptions): Promise<GoldPriceRefreshResult> {
  if (!isOnline(online)) return { status: "offline" };
  if (typeof fetcher !== "function") {
    return {
      status: "failed",
      kind: "network",
      reason: "Pengambilan harga publik tidak tersedia.",
    };
  }

  let response: Response;
  try {
    response = await fetcher(PUBLIC_GOLD_PRICES_PATH, {
      ...PUBLIC_GOLD_PRICES_REQUEST,
      headers: { ...PUBLIC_GOLD_PRICES_REQUEST.headers },
    });
  } catch (error) {
    return {
      status: "failed",
      kind: "network",
      reason: errorMessage(error),
    };
  }
  if (!response.ok) {
    return {
      status: "failed",
      kind: "http",
      reason: `Berkas harga publik mengembalikan HTTP ${response.status}.`,
    };
  }

  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    return {
      status: "failed",
      kind: "network",
      reason: errorMessage(error),
    };
  }

  const now = clock();
  const today = todayInJakarta(now);
  let file: GoldPricesFile;
  try {
    file = parseGoldPricesJson(text, { today, now });
  } catch (error) {
    return {
      status: "failed",
      kind: "invalid",
      reason: errorMessage(error),
    };
  }

  try {
    const written = await repository.write(file, { today, now });
    return written === "stale"
      ? { status: "stale", file }
      : { status: "updated", file };
  } catch (error) {
    return {
      status: "failed",
      kind: "storage",
      reason: errorMessage(error),
    };
  }
}

/**
 * The browser checks the public file shortly after each scheduled publication
 * slot while the app stays open, using the same Asia/Jakarta clock.
 */
export function nextGoldPriceCheckAt(now: Date): Date {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError("Waktu pemeriksaan harga tidak valid.");
  }
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = wib.getUTCMonth();
  const day = wib.getUTCDate();
  for (const hour of CHECK_SLOTS) {
    const candidate =
      Date.UTC(year, month, day, hour, CHECK_GRACE_MINUTES) - WIB_OFFSET_MS;
    if (candidate > now.getTime()) return new Date(candidate);
  }
  return new Date(
    Date.UTC(year, month, day + 1, CHECK_SLOTS[0], CHECK_GRACE_MINUTES) -
      WIB_OFFSET_MS,
  );
}

export function msUntilNextGoldPriceCheck(now: Date): number {
  return Math.max(0, nextGoldPriceCheckAt(now).getTime() - now.getTime());
}
