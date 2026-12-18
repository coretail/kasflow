import { z } from "zod";
import {
  addCalendarDays,
  assertCalendarDate,
  todayInJakarta,
} from "./calendar";

export const GOLD_PRICE_SCHEMA_VERSION = 1 as const;
export const GOLD_PRICE_RETENTION_DAYS = 30;
/** Accommodates minor device/server clock drift without accepting future poisoning. */
export const GOLD_PRICE_MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export const GOLD_PRICE_BRANDS = ["ANTAM", "UBS", "Galeri 24"] as const;

export type GoldPriceBrand = (typeof GOLD_PRICE_BRANDS)[number];

export interface GoldPriceContext {
  /** Business date in Asia/Jakarta (YYYY-MM-DD) used to reject future dates. */
  today: string;
  /** Injectable validation clock; defaults to the current date and time. */
  now?: Date;
}

const calendarDate = z.iso.date().refine((date) => date >= "0001-01-01", {
  message: "Tanggal harus berada antara tahun 0001 dan 9999.",
});

const timestamp = z.iso.datetime();
const rupiahPerGram = z.int().positive();

export const goldPricePointSchema = z.strictObject({
  brand: z.enum(GOLD_PRICE_BRANDS),
  source: z.string().trim().min(1),
  publishedDate: calendarDate,
  sellPerGram: rupiahPerGram,
  buybackPerGram: rupiahPerGram,
  fetchedAt: timestamp,
});

export const goldPricesFileSchema = z
  .strictObject({
    schemaVersion: z.literal(GOLD_PRICE_SCHEMA_VERSION),
    generatedAt: timestamp,
    prices: z.array(goldPricePointSchema),
  })
  .superRefine((file, context) => {
    const seen = new Set<string>();
    file.prices.forEach((price, index) => {
      const key = `${price.brand}\u0000${price.publishedDate}`;
      if (seen.has(key)) {
        context.addIssue({
          code: "custom",
          path: ["prices", index],
          message: "Satu merek hanya boleh memiliki satu titik per tanggal.",
        });
      }
      seen.add(key);
    });
  });

export type GoldPricePoint = z.infer<typeof goldPricePointSchema>;
export type GoldPricesFile = z.infer<typeof goldPricesFileSchema>;

function contextNow({ now = new Date() }: GoldPriceContext): Date {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError("Waktu validasi harga tidak valid.");
  }
  return now;
}

function assertNotFutureTimestamp(
  timestamp: string,
  now: Date,
  label: string,
): void {
  if (Date.parse(timestamp) > now.getTime() + GOLD_PRICE_MAX_CLOCK_SKEW_MS) {
    throw new RangeError(`${label} tidak boleh di masa depan.`);
  }
}

function validatePointTiming(
  point: GoldPricePoint,
  { today }: GoldPriceContext,
  now: Date,
  generatedAt?: string,
): void {
  const currentDate = calendarDate.parse(today);
  assertNotFutureTimestamp(point.fetchedAt, now, "Waktu pengambilan harga");
  if (generatedAt !== undefined) {
    if (Date.parse(point.fetchedAt) > Date.parse(generatedAt)) {
      throw new RangeError(
        "Waktu pengambilan tidak boleh setelah waktu pembuatan berkas.",
      );
    }
  }
  if (point.publishedDate > currentDate) {
    throw new RangeError("Tanggal publikasi tidak boleh di masa depan.");
  }
  if (point.publishedDate > todayInJakarta(now)) {
    throw new RangeError("Tanggal publikasi tidak boleh di masa depan.");
  }
  if (point.publishedDate > todayInJakarta(new Date(point.fetchedAt))) {
    throw new RangeError(
      "Tanggal publikasi tidak boleh setelah tanggal pengambilan.",
    );
  }
}

export function parseGoldPricePoint(
  input: unknown,
  context: GoldPriceContext,
): GoldPricePoint {
  const point = goldPricePointSchema.parse(input);
  const now = contextNow(context);
  validatePointTiming(point, context, now);
  return point;
}

export function parseGoldPrices(
  input: unknown,
  context: GoldPriceContext,
): GoldPricesFile {
  const file = goldPricesFileSchema.parse(input);
  const now = contextNow(context);
  assertNotFutureTimestamp(file.generatedAt, now, "Waktu pembuatan berkas");
  for (const point of file.prices) {
    validatePointTiming(point, context, now, file.generatedAt);
  }
  return file;
}

/**
 * Keeps 30 Jakarta calendar days inclusive plus the latest valid point for
 * each brand even when that last point is older than the window.
 */
export function retainGoldPriceWindow(
  prices: readonly GoldPricePoint[],
  today: string,
): GoldPricePoint[] {
  assertCalendarDate(today);
  const windowStart = addCalendarDays(today, -(GOLD_PRICE_RETENTION_DAYS - 1));
  const kept: GoldPricePoint[] = [];
  for (const brand of GOLD_PRICE_BRANDS) {
    const brandPoints = prices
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
  return kept;
}

export function parseGoldPricesJson(
  text: string,
  context: GoldPriceContext,
): GoldPricesFile {
  let input: unknown;
  try {
    input = JSON.parse(text) as unknown;
  } catch (error) {
    throw new RangeError("Respons harga emas bukan JSON yang valid.", {
      cause: error,
    });
  }
  return parseGoldPrices(input, context);
}
