import { z } from "zod";

export const GOLD_PRICE_SCHEMA_VERSION = 1 as const;

export const GOLD_PRICE_BRANDS = ["ANTAM", "UBS", "Galeri 24"] as const;

export type GoldPriceBrand = (typeof GOLD_PRICE_BRANDS)[number];

export interface GoldPriceContext {
  /** Business date in Asia/Jakarta (YYYY-MM-DD) used to reject future dates. */
  today: string;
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

export function parseGoldPricePoint(
  input: unknown,
  { today }: GoldPriceContext,
): GoldPricePoint {
  const point = goldPricePointSchema.parse(input);
  const currentDate = calendarDate.parse(today);
  if (point.publishedDate > currentDate) {
    throw new RangeError("Tanggal publikasi tidak boleh di masa depan.");
  }
  return point;
}

export function parseGoldPrices(
  input: unknown,
  { today }: GoldPriceContext,
): GoldPricesFile {
  const file = goldPricesFileSchema.parse(input);
  const currentDate = calendarDate.parse(today);
  if (file.prices.some((price) => price.publishedDate > currentDate)) {
    throw new RangeError("Tanggal publikasi tidak boleh di masa depan.");
  }
  return file;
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
