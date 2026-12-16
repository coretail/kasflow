// @vitest-environment node
import { expect, it } from "vitest";
import {
  formatGoldWeight,
  goldTransactionAmount,
  normalizeGoldBrand,
  parseGoldWeight,
} from "./gold";

it("canonicalizes built-in aliases and custom brand names", () => {
  expect([" antam ", "AnTaM", " A N T A M "].map(normalizeGoldBrand)).toEqual([
    "ANTAM",
    "ANTAM",
    "ANTAM",
  ]);
  expect(normalizeGoldBrand(" uBs ")).toBe("UBS");
  expect(normalizeGoldBrand(" gALeri   24 ")).toBe("Galeri 24");
  expect(normalizeGoldBrand("galeri24")).toBe("Galeri 24");
  expect(normalizeGoldBrand("  logam\t NUSANTARA  ")).toBe("Logam Nusantara");
  expect(normalizeGoldBrand(" LOGAM nusantara ")).toBe(
    normalizeGoldBrand("logam Nusantara"),
  );
  expect(normalizeGoldBrand("cafe\u0301 emas")).toBe(
    normalizeGoldBrand("CAFÉ EMAS"),
  );
  expect(() => normalizeGoldBrand(" \t ")).toThrow(RangeError);
});

it("parses exact decimal grams and formats them back without floating point", () => {
  expect(parseGoldWeight("0.0001")).toBe(1);
  expect(parseGoldWeight(" 0,125 ")).toBe(1250);
  expect(parseGoldWeight("001.2500")).toBe(12500);
  expect(formatGoldWeight(0)).toBe("0,0000");
  for (const units of [1, 1250, 10_000, Number.MAX_SAFE_INTEGER]) {
    expect(parseGoldWeight(formatGoldWeight(units))).toBe(units);
  }
  expect(formatGoldWeight(Number.MAX_SAFE_INTEGER)).toBe("900719925474,0991");
});

it.each([
  "",
  "0",
  "0,0000",
  "-1",
  "+1",
  "0,00001",
  "1e3",
  "1,2.3",
  "1.000.000",
  "1,000,000",
  ".1",
  "1.",
  "900719925474,0992",
])("rejects invalid weight %s", (value) => {
  expect(() => parseGoldWeight(value)).toThrow(RangeError);
});

it("calculates AC18 and rounds half up only once", () => {
  expect(goldTransactionAmount(parseGoldWeight("0.0001"), 2_005_000)).toBe(201);
  expect(goldTransactionAmount(1, 5_000)).toBe(1);
  expect(goldTransactionAmount(1, 14_999)).toBe(1);
  expect(goldTransactionAmount(1, 15_000)).toBe(2);
  expect(goldTransactionAmount(10_000, Number.MAX_SAFE_INTEGER)).toBe(
    Number.MAX_SAFE_INTEGER,
  );
  expect(goldTransactionAmount(Number.MAX_SAFE_INTEGER, 10_000)).toBe(
    Number.MAX_SAFE_INTEGER,
  );
  expect(() => goldTransactionAmount(1, 4_999)).toThrow(RangeError);
  expect(() => goldTransactionAmount(Number.MAX_SAFE_INTEGER, 10_001)).toThrow(
    RangeError,
  );
});

it.each([0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity])(
  "rejects invalid units and prices %s",
  (value) => {
    expect(() => goldTransactionAmount(value, 10_000)).toThrow(RangeError);
    expect(() => goldTransactionAmount(10_000, value)).toThrow(RangeError);
    if (value !== 0) expect(() => formatGoldWeight(value)).toThrow(RangeError);
  },
);
