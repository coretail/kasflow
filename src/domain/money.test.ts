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
    selectionBefore: { start: caret, end: caret },
    ...edit,
  });
}

/** Simulates Backspace deleting the character before `caret`. */
function backspace(displayed: string, caret: number, signed = false) {
  const raw =
    caret === 0
      ? displayed
      : displayed.slice(0, caret - 1) + displayed.slice(caret);
  return formatRupiahInput({
    previous: displayed,
    raw,
    caret: caret === 0 ? 0 : caret - 1,
    inputType: "deleteContentBackward",
    data: null,
    signed,
    selectionBefore: { start: caret, end: caret },
  });
}

/** Simulates Delete removing the character at `caret`. */
function forwardDelete(displayed: string, caret: number, signed = false) {
  const raw =
    caret >= displayed.length
      ? displayed
      : displayed.slice(0, caret) + displayed.slice(caret + 1);
  return formatRupiahInput({
    previous: displayed,
    raw,
    caret,
    inputType: "deleteContentForward",
    data: null,
    signed,
    selectionBefore: { start: caret, end: caret },
  });
}

/** Simulates replacing `displayed[start:end]` with `replacement`. */
function replaceRange(
  displayed: string,
  start: number,
  end: number,
  replacement: string,
  edit: Omit<
    RupiahInputEdit,
    "previous" | "raw" | "caret" | "selectionBefore"
  > = {},
  signed = false,
) {
  const raw = displayed.slice(0, start) + replacement + displayed.slice(end);
  return formatRupiahInput({
    previous: displayed,
    raw,
    caret: start + replacement.length,
    signed,
    selectionBefore: { start, end },
    ...edit,
  });
}

/** Simulates deleting the selection `displayed[start:end]`. */
function deleteRange(
  displayed: string,
  start: number,
  end: number,
  direction: "backward" | "forward",
  signed = false,
) {
  const raw = displayed.slice(0, start) + displayed.slice(end);
  return formatRupiahInput({
    previous: displayed,
    raw,
    caret: start,
    inputType:
      direction === "backward"
        ? "deleteContentBackward"
        : "deleteContentForward",
    data: null,
    signed,
    selectionBefore: { start, end },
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

it("preserves shorter replacements without inputType instead of reading them as deletions", () => {
  // Regression: a shorter replacement used to be classified by length as a
  // deletion, so 1.000.000 replaced by 12.50 was regrouped to 1.250.
  for (const raw of ["12.50", "12,50", "1.2.3", "1.000,50"]) {
    const result = replaceRange("1.000.000", 0, 9, raw);
    expect(result.text).toBe(raw);
    expect(result.caret).toBe(raw.length);
    expect(() => parseRupiah(result.text)).toThrow(RangeError);
  }
  const signed = replaceRange("1.000.000", 0, 9, "-12.50", {}, true);
  expect(signed.text).toBe("-12.50");
  expect(() => parseRupiah(signed.text)).toThrow(RangeError);
  // Valid shorter replacements still regroup and parse.
  expect(replaceRange("1.000.000", 0, 9, "1250").text).toBe("1.250");
  expect(replaceRange("1.000.000", 0, 9, "1.250").text).toBe("1.250");
  expect(replaceRange("1.000.000", 0, 9, "0").text).toBe("0");
  expect(replaceRange("-1.000.000", 0, 10, "-1250", {}, true).text).toBe(
    "-1.250",
  );
  expect(
    parseRupiah(replaceRange("-1.000.000", 0, 10, "-1250", {}, true).text),
  ).toBe(-1250);
});

it("classifies replacements by text diff across lengths and metadata shapes", () => {
  // Same-length replacement without metadata.
  expect(replaceRange("1.250", 2, 5, "50.").text).toBe("1.50.");
  // Longer replacement without metadata.
  expect(replaceRange("125", 0, 3, "12.50").text).toBe("12.50");
  // Partial shorter replacement without metadata.
  expect(replaceRange("12.500", 3, 6, "50").text).toBe("12.50");
  // Paste metadata replacing a valid amount with a fraction.
  expect(
    replaceRange("1.000.000", 0, 9, "12.50", {
      inputType: "insertFromPaste",
      data: null,
    }).text,
  ).toBe("12.50");
  // Neither a pure insertion nor a pure deletion: both sides of the diff
  // changed, so the text must be preserved rather than regrouped.
  expect(
    formatRupiahInput({ previous: "1.250", raw: "12.5", caret: 4 }).text,
  ).toBe("12.5");
  // Out-of-range replacement is preserved, never rounded into range.
  const overflow = replaceRange("1.000.000", 0, 9, "9007199254740992");
  expect(overflow.text).toBe("9007199254740992");
  expect(() => parseRupiah(overflow.text)).toThrow(RangeError);
});

it("does not trap Delete or Backspace on a thousand separator", () => {
  // | marks the caret. Forward deleting the separator deletes the digit
  // to its right; backward deleting it deletes the digit to its left.
  expect(forwardDelete("1.250", 1)).toEqual({ text: "150", caret: 1 });
  expect(backspace("1.250", 2)).toEqual({ text: "250", caret: 0 });
  expect(forwardDelete("12.500", 2)).toEqual({ text: "1.200", caret: 3 });
  expect(backspace("12.500", 3)).toEqual({ text: "1.500", caret: 1 });
  expect(forwardDelete("1.000.000", 5)).toEqual({ text: "100.000", caret: 5 });
  expect(backspace("1.000.000", 6)).toEqual({ text: "100.000", caret: 3 });
  expect(forwardDelete("-1.250", 2, true)).toEqual({
    text: "-150",
    caret: 2,
  });
  expect(backspace("-1.250", 3, true)).toEqual({ text: "-250", caret: 1 });
});

it("deletes middle digits and keeps deleting on repeated presses", () => {
  expect(forwardDelete("1.250", 3)).toEqual({ text: "120", caret: 2 });
  expect(backspace("1.250", 4)).toEqual({ text: "120", caret: 2 });

  let forward = { text: "1.250", caret: 1 };
  forward = forwardDelete(forward.text, forward.caret);
  expect(forward).toEqual({ text: "150", caret: 1 });
  forward = forwardDelete(forward.text, forward.caret);
  expect(forward).toEqual({ text: "10", caret: 1 });
  forward = forwardDelete(forward.text, forward.caret);
  expect(forward).toEqual({ text: "1", caret: 1 });
  // Nothing deletable to the right: value and caret stay put.
  forward = forwardDelete(forward.text, forward.caret);
  expect(forward).toEqual({ text: "1", caret: 1 });

  let backward = backspace("1.250", 2);
  expect(backward).toEqual({ text: "250", caret: 0 });
  backward = backspace(backward.text, backward.caret);
  expect(backward).toEqual({ text: "250", caret: 0 });
});

it("deletes selections across separators and can empty the field", () => {
  expect(deleteRange("12.500", 1, 4, "backward")).toEqual({
    text: "100",
    caret: 1,
  });
  expect(deleteRange("1.250", 0, 5, "backward")).toEqual({
    text: "",
    caret: 0,
  });
  expect(deleteRange("1.250", 0, 5, "forward")).toEqual({
    text: "",
    caret: 0,
  });
  // Deleting the sign together with a digit keeps the remaining digits.
  expect(deleteRange("-1.250", 0, 2, "backward", true)).toEqual({
    text: "250",
    caret: 0,
  });
  // A selection replaced by new text is judged as the new text alone.
  expect(replaceRange("1.250", 0, 5, "500").text).toBe("500");
  expect(replaceRange("1.250", 0, 5, "").text).toBe("");
});

it("moves across a separator conservatively when delete direction is unknowable", () => {
  // No inputType and no captured selection: the value must not change,
  // and the caret moves across the separator instead of staying trapped.
  expect(
    formatRupiahInput({ previous: "1.250", raw: "1250", caret: 1 }),
  ).toEqual({ text: "1.250", caret: 2 });
});

it("preserves ambiguous deletion-shaped replacements without metadata or selection", () => {
  // Regression: without inputType and without selectionBefore, a replacement
  // such as 12.500 -> 12.50 is indistinguishable from deleting the last
  // digit. It must not be regrouped into a different valid amount.
  // These calls intentionally bypass every helper: no selection is
  // injected implicitly.
  const cases: Array<[string, string, boolean?]> = [
    ["12.500", "12.50"],
    ["12.500", "12.5"],
    ["1.250", "1.25"],
    ["100.000", "100.00"],
    ["1.000.000", "1.000.00"],
    ["1.000.000", "12.50"],
    ["-12.500", "-12.50", true],
  ];
  for (const [previous, raw, signed] of cases) {
    const result = formatRupiahInput({
      previous,
      raw,
      caret: raw.length,
      inputType: undefined,
      data: null,
      selectionBefore: null,
      signed,
    });
    expect(result.text).toBe(raw);
    expect(() => parseRupiah(result.text)).toThrow(RangeError);
  }
  // Results that are already valid regroup with identical digits.
  expect(
    formatRupiahInput({
      previous: "12.500",
      raw: "1250",
      caret: 4,
      selectionBefore: null,
    }),
  ).toEqual({ text: "1.250", caret: 5 });
  expect(
    formatRupiahInput({
      previous: "12.500",
      raw: "1.250",
      caret: 5,
      selectionBefore: null,
    }).text,
  ).toBe("1.250");
  expect(
    formatRupiahInput({
      previous: "12.500",
      raw: "0",
      caret: 1,
      selectionBefore: null,
    }),
  ).toEqual({ text: "0", caret: 1 });
  expect(
    formatRupiahInput({
      previous: "12.500",
      raw: "",
      caret: 0,
      selectionBefore: null,
    }),
  ).toEqual({ text: "", caret: 0 });
  expect(
    formatRupiahInput({
      previous: "-12.500",
      raw: "-1250",
      caret: 5,
      signed: true,
      selectionBefore: null,
    }).text,
  ).toBe("-1.250");
});

it("regroups a deletion-shaped result only with deletion evidence", () => {
  const base = { previous: "12.500", raw: "12.50", caret: 5, data: null };
  // Full metadata plus captured selection: a real Backspace.
  expect(
    formatRupiahInput({
      ...base,
      inputType: "deleteContentBackward",
      selectionBefore: { start: 6, end: 6 },
    }),
  ).toEqual({ text: "1.250", caret: 5 });
  // Metadata without any captured selection.
  expect(
    formatRupiahInput({ ...base, inputType: "deleteContentBackward" }),
  ).toEqual({ text: "1.250", caret: 5 });
  // Captured selection without event metadata.
  expect(
    formatRupiahInput({ ...base, selectionBefore: { start: 6, end: 6 } }),
  ).toEqual({ text: "1.250", caret: 5 });
  // Forward deletion evidence at the last digit.
  expect(
    formatRupiahInput({
      previous: "12.500",
      raw: "12.50",
      caret: 5,
      data: null,
      inputType: "deleteContentForward",
      selectionBefore: { start: 5, end: 5 },
    }),
  ).toEqual({ text: "1.250", caret: 5 });
});

it("still groups sequential typing when no metadata or selection is available", () => {
  let state = { text: "", caret: 0 };
  for (const char of "12500") {
    const raw =
      state.text.slice(0, state.caret) + char + state.text.slice(state.caret);
    state = formatRupiahInput({
      previous: state.text,
      raw,
      caret: state.caret + 1,
      selectionBefore: null,
    });
  }
  expect(state.text).toBe("12.500");
  let fraction = { text: "", caret: 0 };
  for (const char of "12.50") {
    const raw =
      fraction.text.slice(0, fraction.caret) +
      char +
      fraction.text.slice(fraction.caret);
    fraction = formatRupiahInput({
      previous: fraction.text,
      raw,
      caret: fraction.caret + 1,
      selectionBefore: null,
    });
  }
  expect(fraction.text).toBe("12.50");
});

it("deletes only the selected separator characters", () => {
  expect(deleteRange("1.250", 1, 2, "forward")).toEqual({
    text: "1.250",
    caret: 1,
  });
  expect(deleteRange("1.250", 1, 2, "backward")).toEqual({
    text: "1.250",
    caret: 1,
  });
  expect(deleteRange("12.500", 2, 3, "forward")).toEqual({
    text: "12.500",
    caret: 2,
  });
  expect(deleteRange("12.500", 2, 3, "backward")).toEqual({
    text: "12.500",
    caret: 2,
  });
  expect(deleteRange("1.000.000", 1, 2, "forward")).toEqual({
    text: "1.000.000",
    caret: 1,
  });
  expect(deleteRange("1.000.000", 5, 6, "backward")).toEqual({
    text: "1.000.000",
    caret: 5,
  });
  expect(deleteRange("-1.250", 2, 3, "forward", true)).toEqual({
    text: "-1.250",
    caret: 2,
  });
  expect(deleteRange("-1.250", 2, 3, "backward", true)).toEqual({
    text: "-1.250",
    caret: 2,
  });
  // Selection-only evidence (no inputType) still protects the digits.
  expect(
    formatRupiahInput({
      previous: "1.250",
      raw: "1250",
      caret: 1,
      selectionBefore: { start: 1, end: 2 },
    }),
  ).toEqual({ text: "1.250", caret: 1 });
  // Metadata-only forward deletion of a lone caret before the separator
  // keeps deleting the following digit (no selection was captured).
  expect(
    formatRupiahInput({
      previous: "1.250",
      raw: "1250",
      caret: 1,
      data: null,
      inputType: "deleteContentForward",
      selectionBefore: null,
    }),
  ).toEqual({ text: "150", caret: 1 });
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
