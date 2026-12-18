import type { GoldPricesFile } from "../gold-prices";

// Synthetic values only. They do not mirror any provider's live prices.
export const completeGoldPrices = {
  schemaVersion: 1,
  generatedAt: "2026-12-18T03:00:00.000Z",
  prices: [
    {
      brand: "ANTAM",
      source: "fixture",
      publishedDate: "2026-12-18",
      sellPerGram: 2_500_000,
      buybackPerGram: 2_200_000,
      fetchedAt: "2026-12-18T02:55:00.000Z",
    },
    {
      brand: "UBS",
      source: "fixture",
      publishedDate: "2026-12-18",
      sellPerGram: 2_450_000,
      buybackPerGram: 2_150_000,
      fetchedAt: "2026-12-18T02:55:05.000Z",
    },
    {
      brand: "Galeri 24",
      source: "fixture",
      publishedDate: "2026-12-18",
      sellPerGram: 2_400_000,
      buybackPerGram: 2_100_000,
      fetchedAt: "2026-12-18T02:55:10.000Z",
    },
  ],
} satisfies GoldPricesFile;

export const partialGoldPrices = {
  schemaVersion: 1,
  generatedAt: "2026-12-17T08:00:00.000Z",
  prices: [
    {
      brand: "ANTAM",
      source: "fixture",
      publishedDate: "2026-12-17",
      sellPerGram: 2_490_000,
      buybackPerGram: 2_190_000,
      fetchedAt: "2026-12-17T07:55:00.000Z",
    },
  ],
} satisfies GoldPricesFile;
