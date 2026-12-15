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

interface TextDiff {
  /** Index in `previous` where the changed segment starts. */
  start: number;
  removed: string;
  inserted: string;
}

/**
 * Compares the previous displayed text with the new raw text. Unlike a
 * length comparison, a replacement that is shorter than the previous text
 * still shows up with both `removed` and `inserted` non-empty, so it can
 * never be mistaken for a deletion.
 */
function diffText(previous: string, raw: string): TextDiff {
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
  return {
    start,
    removed: previous.slice(start, previousEnd),
    inserted: raw.slice(start, rawEnd),
  };
}

type DeleteDirection = "backward" | "forward" | "range" | "ambiguous";

type EditKind =
  | { type: "none" }
  | { type: "insert"; text: string }
  | { type: "replace" }
  | { type: "delete"; direction: DeleteDirection; removed: string };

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
  /**
   * Selection captured before the edit (from beforeinput). Disambiguates
   * forward/backward deletion of a separator when the browser does not
   * report `inputType`.
   */
  selectionBefore?: { start: number; end: number } | null;
}

function classifyEdit(
  edit: RupiahInputEdit,
  diff: TextDiff,
): { kind: EditKind; inputType: string } {
  const selection = edit.selectionBefore ?? null;
  const hasSelection = selection !== null && selection.start < selection.end;
  const { inputType } = edit;

  if (inputType) {
    if (inputType.startsWith("delete")) {
      if (hasSelection || inputType === "deleteByCut") {
        return {
          kind: { type: "delete", direction: "range", removed: diff.removed },
          inputType,
        };
      }
      if (
        inputType === "deleteContentForward" ||
        inputType === "deleteWordForward"
      ) {
        return {
          kind: {
            type: "delete",
            direction: diff.removed.length > 1 ? "range" : "forward",
            removed: diff.removed,
          },
          inputType,
        };
      }
      return {
        kind: {
          type: "delete",
          direction: diff.removed.length > 1 ? "range" : "backward",
          removed: diff.removed,
        },
        inputType,
      };
    }
    if (inputType === "insertText") {
      return {
        kind: { type: "insert", text: edit.data ?? diff.inserted },
        inputType,
      };
    }
    // Paste, drop, replacement and autofill are judged by their final text.
    return { kind: { type: "replace" }, inputType };
  }

  // No event metadata: classify purely from the text difference.
  if (diff.removed === "" && diff.inserted === "") {
    return { kind: { type: "none" }, inputType: "" };
  }
  if (selection && hasSelection) {
    // A range selection anchors the edit: text before and after the
    // selection must survive verbatim unless the selection was replaced.
    // This separates replacing "500" with "50" (inserted text that the
    // plain diff reads as deleting the last "0") from deleting a range.
    const sel = selection;
    const before = edit.previous.slice(0, sel.start);
    const after = edit.previous.slice(sel.end);
    if (
      edit.raw.startsWith(before) &&
      edit.raw.endsWith(after) &&
      edit.raw.length >= before.length + after.length
    ) {
      const middle = edit.raw.slice(
        before.length,
        edit.raw.length - after.length,
      );
      return middle === ""
        ? {
            kind: { type: "delete", direction: "range", removed: diff.removed },
            inputType: "",
          }
        : { kind: { type: "replace" }, inputType: "" };
    }
  }
  if (diff.removed === "") {
    return { kind: { type: "insert", text: diff.inserted }, inputType: "" };
  }
  if (diff.inserted !== "") {
    return { kind: { type: "replace" }, inputType: "" };
  }
  // Pure deletion. A captured selection decides direction; without one a
  // multi-character removal is a range deletion and a lone separator is
  // ambiguous, while a lone digit or sign deletes the same either way.
  if (hasSelection || diff.removed.length > 1) {
    return {
      kind: { type: "delete", direction: "range", removed: diff.removed },
      inputType: "",
    };
  }
  if (selection) {
    return {
      kind: {
        type: "delete",
        direction: selection.start <= diff.start ? "forward" : "backward",
        removed: diff.removed,
      },
      inputType: "",
    };
  }
  return {
    kind: {
      type: "delete",
      direction: diff.removed === "." ? "ambiguous" : "backward",
      removed: diff.removed,
    },
    inputType: "",
  };
}

/**
 * Formats a Rupiah amount field while the user edits it.
 *
 * The edit kind (insert, replace, delete) comes from the event metadata
 * when available and otherwise from the text diff plus the captured
 * pre-edit selection — never from a length comparison, so a shorter
 * replacement cannot be misread as a deletion and regrouped into a
 * different amount. Digits typed into an already valid plain/grouped
 * amount are regrouped, but digits typed after an explicit "." (a fraction
 * in progress such as "12.5") and any invalid replacement are left exactly
 * as typed so validation can reject them. A deletion-shaped diff is only
 * regrouped when a delete inputType or a captured pre-edit selection proves
 * a deletion happened; without that evidence an invalid result is kept. Deleting the separator next to
 * the caret deletes the adjacent digit in the delete direction instead of
 * restoring the separator forever; when the direction is unknowable the
 * value is preserved and the caret moves across the separator.
 */
export function formatRupiahInput(edit: RupiahInputEdit): {
  text: string;
  caret: number;
} {
  const { previous, raw, signed = false } = edit;
  const clampedCaret = Math.min(Math.max(edit.caret, 0), raw.length);
  const { sign, body } = signed ? splitSign(raw) : { sign: "", body: raw };
  const unchanged = { text: raw, caret: clampedCaret };

  if (body === "" || !/^[0-9.]*$/.test(body)) return unchanged;
  const rawDigits = body.replaceAll(".", "");
  if (rawDigits === "") return unchanged;

  const rawValid = isPlainOrGrouped(body);
  const previousBody = signed ? splitSign(previous).body : previous;
  const previousValid = previousBody === "" || isPlainOrGrouped(previousBody);

  const diff = diffText(previous, raw);
  const { kind, inputType } = classifyEdit(edit, diff);
  if (inputType.includes("Composition")) return unchanged;
  if (kind.type === "none") return unchanged;

  const bodyStart = raw.length - body.length;
  const caretInBody = Math.min(
    Math.max(clampedCaret - bodyStart, 0),
    body.length,
  );
  const digitsBefore = body.slice(0, caretInBody).replace(/\D/g, "").length;

  // Regroups `digits`, refusing to round anything outside the safe range.
  const formatDigits = (
    digits: string,
    caretDigits: number,
  ): { text: string; caret: number } => {
    if (digits === "" || BigInt(digits) > MAX_SAFE_BIGINT) return unchanged;
    const text = sign + integerFormat.format(Number(BigInt(digits)));
    return { text, caret: caretAfterDigits(text, caretDigits, sign.length) };
  };

  if (kind.type === "insert") {
    if (kind.text === ".") return unchanged;
    const typedDigit = /^[0-9]$/.test(kind.text);
    if (typedDigit ? previousValid || rawValid : rawValid) {
      return formatDigits(rawDigits, digitsBefore);
    }
    return unchanged;
  }

  if (kind.type === "replace") {
    return rawValid ? formatDigits(rawDigits, digitsBefore) : unchanged;
  }

  // Deletion. Without deletion evidence (no delete inputType and no
  // captured pre-edit selection) a deletion-shaped diff that leaves an
  // invalid amount may really be a replacement, so preserve the typed
  // text instead of regrouping it into a different valid amount. When the
  // result is already a valid plain/grouped amount its digits are the
  // same either way, so regrouping cannot change the value.
  const hasDeletionEvidence =
    edit.selectionBefore != null ||
    (edit.inputType?.startsWith("delete") ?? false);
  if (!hasDeletionEvidence && !rawValid) return unchanged;

  // Removing a lone separator from a valid amount would restore
  // it verbatim and trap the caret, so delete the adjacent digit in the
  // direction of travel instead.
  if (kind.removed === "." && previousValid && kind.direction !== "range") {
    if (kind.direction === "ambiguous") {
      if (BigInt(rawDigits) > MAX_SAFE_BIGINT) return unchanged;
      const text = sign + integerFormat.format(Number(BigInt(rawDigits)));
      let caret = caretAfterDigits(text, digitsBefore, sign.length);
      if (text[caret] === ".") caret++;
      return { text, caret };
    }
    const deleteIndex =
      kind.direction === "forward" ? digitsBefore : digitsBefore - 1;
    if (deleteIndex < 0 || deleteIndex >= rawDigits.length) {
      return formatDigits(rawDigits, digitsBefore);
    }
    const effective =
      rawDigits.slice(0, deleteIndex) + rawDigits.slice(deleteIndex + 1);
    return formatDigits(effective, Math.max(0, deleteIndex));
  }

  return previousValid || rawValid
    ? formatDigits(rawDigits, digitsBefore)
    : unchanged;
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
