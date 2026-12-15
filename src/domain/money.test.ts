// @vitest-environment node
import { expect, it } from "vitest";
import {
  addRupiah,
  formatRupiah,
  nonnegativeRupiah,
  parseRupiah,
  positiveRupiah,
  rupiah,
} from "./money";

it("reads Indonesian integer input and formats the full safe range", () => {
  expect(parseRupiah(" −9.007.199.254.740.991 ")).toBe(Number.MIN_SAFE_INTEGER);
  expect(parseRupiah("0")).toBe(0);
  expect(parseRupiah("25000")).toBe(25_000);
  expect(formatRupiah(Number.MAX_SAFE_INTEGER)).toBe("Rp9.007.199.254.740.991");
  expect(formatRupiah(-500)).toBe("-Rp500");
  expect(formatRupiah(-0)).toBe("Rp0");
});

it.each(["", "1,00", "1.2", "1.12.345", "1e3", "Rp100", "9007199254740992"])(
  "rejects invalid Rupiah input %s",
  (value) => {
    expect(() => parseRupiah(value)).toThrow(RangeError);
  },
);

it("enforces positive amounts, nonnegative fees and safe arithmetic", () => {
  expect(nonnegativeRupiah(0)).toBe(0);
  expect(() => nonnegativeRupiah(-1)).toThrow(RangeError);
  expect(() => positiveRupiah(0)).toThrow(RangeError);
  expect(() => rupiah(Number.NaN)).toThrow(RangeError);
  expect(() => rupiah(Infinity)).toThrow(RangeError);
  expect(addRupiah(Number.MAX_SAFE_INTEGER - 1, 1)).toBe(
    Number.MAX_SAFE_INTEGER,
  );
  expect(() => addRupiah(Number.MAX_SAFE_INTEGER, 1)).toThrow(RangeError);
  expect(() => addRupiah(Number.MIN_SAFE_INTEGER, -1)).toThrow(RangeError);
});
