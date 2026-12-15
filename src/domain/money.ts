const idr = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

const integerFormat = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

export function rupiahFromBigInt(value: bigint): number {
  if (value > MAX_SAFE_BIGINT || value < -MAX_SAFE_BIGINT) {
    throw new RangeError(
      "Nominal harus berupa integer Rupiah dalam batas aman.",
    );
  }
  return Number(value);
}

export function bigintRupiah(value: number): bigint {
  return BigInt(rupiah(value));
}

function isPlainOrGrouped(body: string): boolean {
  return /^\d+$/.test(body) || /^\d{1,3}(?:\.\d{3})+$/.test(body);
}

function splitSign(value: string): { sign: string; body: string } {
  if (value.startsWith("-") || value.startsWith("−")) {
    return { sign: "-", body: value.slice(1) };
  }
  return { sign: "", body: value };
}

function caretAfterDigits(
  text: string,
  digitsBefore: number,
  signLength: number,
): number {
  if (digitsBefore <= 0) return signLength;
  let count = 0;
  for (let index = signLength; index < text.length; index++) {
    const char = text[index];
    if (char !== undefined && char >= "0" && char <= "9") {
      count++;
      if (count === digitsBefore) return index + 1;
    }
  }
  return text.length;
}

/**
 * Infers the kind of edit from the previous displayed value when a browser
 * does not report `inputType` (older Safari, synthetic change events).
 * A single inserted character is treated like typed text; anything larger
 * is treated like a paste/replacement and judged by its final text alone.
 */
function inferEdit(
  previous: string,
  raw: string,
): { inputType: string; data: string | null } {
  if (raw.length < previous.length) {
    return { inputType: "deleteContentBackward", data: null };
  }
  let start = 0;
  while (
    start < previous.length &&
    start < raw.length &&
    previous[start] === raw[start]
  ) {
    start++;
  }
  let previousEnd = previous.length;
  let rawEnd = raw.length;
  while (
    previousEnd > start &&
    rawEnd > start &&
    previous[previousEnd - 1] === raw[rawEnd - 1]
  ) {
    previousEnd--;
    rawEnd--;
  }
  const inserted = raw.slice(start, rawEnd);
  if (inserted.length === 1) {
    return { inputType: "insertText", data: inserted };
  }
  return { inputType: "insertFromPaste", data: null };
}

export interface RupiahInputEdit {
  /** Value displayed before the edit (the last committed draft text). */
  previous: string;
  /** Value now shown by the control after the browser applied the edit. */
  raw: string;
  /** Caret position in `raw` after the edit. */
  caret: number;
  inputType?: string;
  data?: string | null;
  /** Allow a leading minus sign (opening balances may be negative). */
  signed?: boolean;
}

/**
 * Formats a Rupiah amount field while the user edits it.
 *
 * The previous text decides whether digit insertions may regroup the value:
 * digits typed into an already valid plain/grouped amount are regrouped,
 * but digits typed after an explicit "." (a fraction in progress such as
 * "12.5") are left exactly as typed so validation can reject them instead
 * of silently storing a different amount. Pasted or replaced text is only
 * regrouped when it is already a plain integer or correctly grouped.
 * Anything else is returned unchanged, preserving the user's input.
 */
export function formatRupiahInput(edit: RupiahInputEdit): {
  text: string;
  caret: number;
} {
  const { previous, raw, signed = false } = edit;
  const clampedCaret = Math.min(Math.max(edit.caret, 0), raw.length);
  const { sign, body } = signed ? splitSign(raw) : { sign: "", body: raw };
  const unchanged = { text: raw, caret: clampedCaret };

  if (body === "" || !/^[0-9.]+$/.test(body)) return unchanged;
  const digits = body.replaceAll(".", "");
  if (digits === "") return unchanged;
  const magnitude = BigInt(digits);
  // Never round an out-of-range value into a different safe amount.
  if (magnitude > MAX_SAFE_BIGINT) return unchanged;

  const rawValid = isPlainOrGrouped(body);
  const previousBody = signed ? splitSign(previous).body : previous;
  const previousValid = previousBody === "" || isPlainOrGrouped(previousBody);

  let { inputType, data } = edit;
  if (!inputType) {
    const inferred = inferEdit(previous, raw);
    inputType = inferred.inputType;
    data = inferred.data;
  }
  if (inputType.includes("Composition")) return unchanged;

  let shouldFormat: boolean;
  if (inputType.startsWith("delete")) {
    // Deleting from a valid amount regroups the remaining digits; deleting
    // the dot of an invalid fraction leaves plain digits, which also group.
    shouldFormat = previousValid || rawValid;
  } else if (inputType === "insertText" && data === ".") {
    // An explicit dot may start a fraction; keep the text as typed.
    shouldFormat = false;
  } else if (inputType === "insertText" && data && /^\d+$/.test(data)) {
    shouldFormat = previousValid || rawValid;
  } else {
    // Paste, drop, replacement, autofill: judge the final text alone.
    shouldFormat = rawValid;
  }
  if (!shouldFormat) return unchanged;

  const text = sign + integerFormat.format(Number(magnitude));
  const bodyStart = raw.length - body.length;
  const caretInBody = Math.min(
    Math.max(clampedCaret - bodyStart, 0),
    body.length,
  );
  const digitsBefore = body.slice(0, caretInBody).replace(/\D/g, "").length;
  return { text, caret: caretAfterDigits(text, digitsBefore, sign.length) };
}

export function rupiah(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(
      "Nominal harus berupa integer Rupiah dalam batas aman.",
    );
  }
  return value === 0 ? 0 : value;
}

export function positiveRupiah(value: number): number {
  if (rupiah(value) <= 0) throw new RangeError("Nominal harus lebih dari nol.");
  return value;
}

export function nonnegativeRupiah(value: number): number {
  if (rupiah(value) < 0) throw new RangeError("Nominal tidak boleh negatif.");
  return value;
}

export function addRupiah(total: number, delta: number): number {
  return rupiahFromBigInt(bigintRupiah(total) + bigintRupiah(delta));
}

export function sumRupiah(values: Iterable<number>): number {
  let total = 0n;
  for (const value of values) total += bigintRupiah(value);
  return rupiahFromBigInt(total);
}

export function parseRupiah(input: string): number {
  const trimmed = input.trim();
  if (!/^[−-]?(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+)$/.test(trimmed)) {
    throw new RangeError("Gunakan angka Rupiah tanpa pecahan.");
  }
  const { sign, body } = splitSign(trimmed);
  const magnitude = BigInt(body.replaceAll(".", ""));
  return rupiahFromBigInt(sign === "-" ? -magnitude : magnitude);
}

export function formatRupiah(value: number): string {
  return idr.format(rupiah(value)).replace(/\s/gu, "");
}
