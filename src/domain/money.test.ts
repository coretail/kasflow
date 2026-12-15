// @vitest-environment node
import { expect, it } from "vitest";
import {
  addRupiah,
  formatRupiah,
  formatRupiahInput,
  nonnegativeRupiah,
  parseRupiah,
  positiveRupiah,
  rupiah,
  sumRupiah,
  type RupiahInputEdit,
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

it.each(["12.50", "12,50", "1.2.3", "1.000,50", "-9007199254740992"])(
  "rejects fractional or out-of-range Rupiah input %s",
  (value) => {
    expect(() => parseRupiah(value)).toThrow(RangeError);
  },
);

it("accepts plain digits and grouped thousands as the same integer", () => {
  expect(parseRupiah("1250")).toBe(1250);
  expect(parseRupiah("1.250")).toBe(1250);
  expect(parseRupiah("-12500")).toBe(-12_500);
  expect(parseRupiah("-12.500")).toBe(-12_500);
  expect(parseRupiah("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER);
  expect(parseRupiah("-9007199254740991")).toBe(Number.MIN_SAFE_INTEGER);
});

/** Simulates a browser edit: insert `inserted` at `caret` in the displayed text. */
function applyEdit(
  displayed: string,
  caret: number,
  inserted: string,
  edit: Omit<RupiahInputEdit, "previous" | "raw" | "caret"> = {
    inputType: "insertText",
    data: inserted,
  },
) {
  const raw = displayed.slice(0, caret) + inserted + displayed.slice(caret);
  return formatRupiahInput({
    previous: displayed,
    raw,
    caret: caret + inserted.length,
    ...edit,
  });
}

/** Simulates Backspace deleting the character before `caret`. */
function backspace(displayed: string, caret: number) {
  const raw = displayed.slice(0, caret - 1) + displayed.slice(caret);
  return formatRupiahInput({
    previous: displayed,
    raw,
    caret: caret - 1,
    inputType: "deleteContentBackward",
    data: null,
  });
}

function typeSequentially(text: string, signed = false) {
  let state = { text: "", caret: 0 };
  for (const char of text) {
    state = applyEdit(state.text, state.caret, char, {
      inputType: "insertText",
      data: char,
      signed,
    });
  }
  return state;
}

it("never rewrites a fraction typed digit by digit into a grouped integer", () => {
  // Regression: typing 12.50 used to become 125 after "5" and 1.250 after "0".
  const fraction = typeSequentially("12.50");
  expect(fraction.text).toBe("12.50");
  expect(() => parseRupiah(fraction.text)).toThrow(RangeError);
  expect(typeSequentially("12,50").text).toBe("12,50");
  expect(typeSequentially("1.2.3").text).toBe("1.2.3");
});

it("groups plain digits typed sequentially and keeps manual grouping intact", () => {
  expect(typeSequentially("1250").text).toBe("1.250");
  expect(typeSequentially("12500").text).toBe("12.500");
  expect(typeSequentially("1000000").text).toBe("1.000.000");
  expect(typeSequentially("1.250").text).toBe("1.250");
  expect(parseRupiah(typeSequentially("1250").text)).toBe(1250);
});

it("formats pasted plain or grouped digits but preserves invalid pasted text", () => {
  const paste = { inputType: "insertFromPaste", data: null };
  expect(applyEdit("", 0, "1250", paste).text).toBe("1.250");
  expect(applyEdit("", 0, "1.250", paste).text).toBe("1.250");
  expect(applyEdit("", 0, "12.50", paste).text).toBe("12.50");
  expect(applyEdit("", 0, "12,50", paste).text).toBe("12,50");
  expect(applyEdit("", 0, "1.000,50", paste).text).toBe("1.000,50");
  expect(applyEdit("", 0, "9007199254740992", paste).text).toBe(
    "9007199254740992",
  );
});

it("keeps caret after the typed digits when grouping or editing in the middle", () => {
  const middle = applyEdit("1.250", 2, "9");
  expect(middle.text).toBe("19.250");
  expect(middle.caret).toBe(2);
  const plain = typeSequentially("1250");
  expect(plain.caret).toBe(plain.text.length);
});

it("reformats deletion from a valid amount but preserves invalid edited text", () => {
  expect(backspace("1.250", 5).text).toBe("125");
  expect(backspace("12.50", 5).text).toBe("12.5");
  // Deleting the dot of an invalid fraction leaves plain digits, which group.
  expect(backspace("12.50", 3).text).toBe("1.250");
  expect(
    formatRupiahInput({
      previous: "1.250",
      raw: "",
      caret: 0,
      inputType: "deleteContentBackward",
      data: null,
    }).text,
  ).toBe("");
});

it("handles a signed opening balance without converting fractions", () => {
  expect(typeSequentially("-12500", true).text).toBe("-12.500");
  expect(parseRupiah(typeSequentially("-12500", true).text)).toBe(-12_500);
  expect(typeSequentially("-12.50", true).text).toBe("-12.50");
  expect(typeSequentially("-0", true).text).toBe("-0");
});

it("infers the edit when the browser does not report inputType", () => {
  let state = { text: "", caret: 0 };
  for (const char of "12500")
    state = applyEdit(state.text, state.caret, char, {});
  expect(state.text).toBe("12.500");
  state = { text: "", caret: 0 };
  for (const char of "12.50")
    state = applyEdit(state.text, state.caret, char, {});
  expect(state.text).toBe("12.50");
});

it("does not round a typed value beyond the safe integer range", () => {
  const overflow = typeSequentially(String(Number.MAX_SAFE_INTEGER + 1));
  expect(overflow.text).not.toBe(formatRupiah(Number.MAX_SAFE_INTEGER));
  expect(() => parseRupiah(overflow.text)).toThrow(RangeError);
});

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
  expect(sumRupiah([])).toBe(0);
  // Full-precision accumulation: a cancelling later value must not be
  // rejected because an intermediate partial sum left the safe range.
  expect(
    sumRupiah([Number.MAX_SAFE_INTEGER, 1, -Number.MAX_SAFE_INTEGER]),
  ).toBe(1);
  expect(
    sumRupiah([Number.MIN_SAFE_INTEGER, -1, -Number.MIN_SAFE_INTEGER]),
  ).toBe(-1);
  expect(() =>
    sumRupiah([Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]),
  ).toThrow(RangeError);
});
