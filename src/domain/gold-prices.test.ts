// @vitest-environment node
import { describe, expect, it } from "vitest";
import { completeGoldPrices, partialGoldPrices } from "./fixtures/gold-prices";
import {
  parseGoldPrices,
  parseGoldPricesJson,
  type GoldPricesFile,
} from "./gold-prices";

const today = {
  today: "2026-12-18",
  now: new Date("2026-12-18T03:05:00.000Z"),
};

function cloneComplete(): GoldPricesFile {
  return structuredClone(completeGoldPrices);
}

describe("public gold price contract", () => {
  it("accepts complete and partial synthetic fixtures", () => {
    expect(parseGoldPrices(completeGoldPrices, today)).toEqual(
      completeGoldPrices,
    );
    expect(parseGoldPrices(partialGoldPrices, today)).toEqual(
      partialGoldPrices,
    );
    expect(
      parseGoldPrices(
        { schemaVersion: 1, generatedAt: "2026-12-18T00:00:00Z", prices: [] },
        today,
      ),
    ).toEqual({
      schemaVersion: 1,
      generatedAt: "2026-12-18T00:00:00Z",
      prices: [],
    });
  });

  it("parses valid JSON and trims the source label", () => {
    const file = cloneComplete();
    const first = file.prices[0]!;
    first.source = "  fixture  ";
    const parsed = parseGoldPricesJson(JSON.stringify(file), today);
    expect(parsed.prices[0]?.source).toBe("fixture");
  });

  it("accepts multiple dates for the same brand and all supported brands", () => {
    const file = cloneComplete();
    file.prices.push({
      ...file.prices[0]!,
      publishedDate: "2026-12-17",
      sellPerGram: 2_490_000,
      buybackPerGram: 2_190_000,
    });
    expect(parseGoldPrices(file, today).prices).toHaveLength(4);
  });

  it("rejects duplicate brand and publication date pairs", () => {
    const file = cloneComplete();
    file.prices.push({ ...file.prices[0]! });
    expect(() => parseGoldPrices(file, today)).toThrow();
  });

  it.each([
    ["non-standard brand", { brand: "ANTAM MULIA RETRO" }],
    ["lowercase brand", { brand: "antam" }],
    ["wrong weight variant", { variant: "standard", weightGram: 1 }],
    ["wrong fraction", { weightGram: 0.5 }],
    ["non-1g fraction metadata", { gramasi: 5 }],
  ])("rejects %s", (_, changes) => {
    const file = cloneComplete();
    file.prices[0] = { ...file.prices[0]!, ...changes } as never;
    expect(() => parseGoldPrices(file, today)).toThrow();
  });

  it("rejects publication dates after the Jakarta business date", () => {
    const file = cloneComplete();
    file.prices[0]!.publishedDate = "2026-12-19";
    expect(() => parseGoldPrices(file, today)).toThrow(RangeError);
    expect(() =>
      parseGoldPrices(cloneComplete(), { today: "2026-12-17", now: today.now }),
    ).toThrow(RangeError);
  });

  it.each([
    ["schemaVersion", { schemaVersion: 2 }],
    ["generatedAt", { generatedAt: undefined }],
    ["root metadata", { generatedAt: "2026-12-18T03:00:00+07:00" }],
    ["prices array", { prices: {} }],
  ])("rejects missing or invalid root %s", (_, changes) => {
    expect(() =>
      parseGoldPrices({ ...cloneComplete(), ...changes }, today),
    ).toThrow();
  });

  it.each([
    ["source", { source: "   " }],
    ["publishedDate", { publishedDate: undefined }],
    ["publishedDate format", { publishedDate: "18-12-2026" }],
    ["publishedDate calendar", { publishedDate: "2026-02-30" }],
    ["fetchedAt", { fetchedAt: undefined }],
    ["fetchedAt UTC", { fetchedAt: "2026-12-18T10:00:00+07:00" }],
    ["sellPerGram", { sellPerGram: 0 }],
    ["buybackPerGram", { buybackPerGram: -1 }],
    ["fractional sellPerGram", { sellPerGram: 2_500_000.5 }],
    ["unsafe buybackPerGram", { buybackPerGram: Number.MAX_SAFE_INTEGER + 1 }],
    ["extra metadata", { weight: 1 }],
  ])("rejects invalid point %s", (_, changes) => {
    const file = cloneComplete();
    file.prices[0] = { ...file.prices[0]!, ...changes } as never;
    expect(() => parseGoldPrices(file, today)).toThrow();
  });

  it.each([
    ["HTML fallback", "<!doctype html><html><body>KasFlow</body></html>"],
    ["truncated JSON", '{"schemaVersion":1,"prices":['],
    ["empty response", ""],
    ["JSON array", "[]"],
    ["JSON null", "null"],
  ])("rejects corrupted response: %s", (_, body) => {
    expect(() => parseGoldPricesJson(body, today)).toThrow();
  });

  it("reports malformed JSON as a contract error", () => {
    expect(() => parseGoldPricesJson("not json", today)).toThrow(RangeError);
  });

  it.each([
    ["generatedAt 2099", { generatedAt: "2099-01-01T00:00:00.000Z" }],
    ["fetchedAt 2099", { fetchedAt: "2099-01-01T00:00:00.000Z" }],
    [
      "fetchedAt after generatedAt",
      {
        generatedAt: "2026-12-18T03:00:00.000Z",
        fetchedAt: "2026-12-18T04:00:00.000Z",
      },
    ],
  ])("rejects unreasonable timestamp metadata: %s", (_, changes) => {
    const file = cloneComplete();
    if ("generatedAt" in changes) file.generatedAt = changes.generatedAt!;
    if ("fetchedAt" in changes) {
      for (const price of file.prices) price.fetchedAt = changes.fetchedAt!;
    }
    expect(() =>
      parseGoldPrices(file, {
        today: "2026-12-18",
        now: new Date("2026-12-18T05:00:00.000Z"),
      }),
    ).toThrow(RangeError);
  });

  it("validates valid timestamps around Jakarta midnight using UTC metadata", () => {
    const beforeMidnight = new Date("2026-12-18T16:59:59.000Z");
    const beforeFile = cloneComplete();
    beforeFile.generatedAt = "2026-12-18T16:59:59.000Z";
    for (const price of beforeFile.prices) {
      price.publishedDate = "2026-12-18";
      price.fetchedAt = "2026-12-18T16:50:00.000Z";
    }
    expect(
      parseGoldPrices(beforeFile, {
        today: "2026-12-18",
        now: beforeMidnight,
      }),
    ).toEqual(beforeFile);

    const afterMidnight = new Date("2026-12-18T17:00:00.000Z");
    const afterFile = cloneComplete();
    afterFile.generatedAt = "2026-12-18T17:00:00.000Z";
    for (const price of afterFile.prices) {
      price.publishedDate = "2026-12-19";
      price.fetchedAt = "2026-12-18T17:00:00.000Z";
    }
    expect(
      parseGoldPrices(afterFile, {
        today: "2026-12-19",
        now: afterMidnight,
      }),
    ).toEqual(afterFile);

    const futureJakartaDate = structuredClone(afterFile);
    expect(() =>
      parseGoldPrices(futureJakartaDate, {
        today: "2026-12-18",
        now: beforeMidnight,
      }),
    ).toThrow(RangeError);
  });

  it("allows clock skew inside tolerance and rejects it beyond tolerance", () => {
    const inside = cloneComplete();
    inside.generatedAt = "2026-12-18T03:10:00.000Z";
    for (const price of inside.prices) {
      price.fetchedAt = "2026-12-18T03:09:00.000Z";
    }
    expect(
      parseGoldPrices(inside, {
        today: "2026-12-18",
        now: new Date("2026-12-18T03:05:00.000Z"),
      }),
    ).toEqual(inside);

    const outside = cloneComplete();
    outside.generatedAt = "2026-12-18T03:10:00.001Z";
    for (const price of outside.prices) {
      price.fetchedAt = "2026-12-18T03:09:00.000Z";
    }
    expect(() =>
      parseGoldPrices(outside, {
        today: "2026-12-18",
        now: new Date("2026-12-18T03:05:00.000Z"),
      }),
    ).toThrow(RangeError);
  });
});
