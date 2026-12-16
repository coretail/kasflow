import { positiveRupiah, rupiahFromBigInt } from "./money";

const UNITS_PER_GRAM = 10_000n;
const MAX_UNITS = BigInt(Number.MAX_SAFE_INTEGER);

/** A single canonical name is also the identity used to compare brands. */
export function normalizeGoldBrand(input: string): string {
  const name = input.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (!name) throw new RangeError("Nama merek wajib diisi.");

  const key = name.toLocaleLowerCase("id-ID");
  switch (key.replaceAll(" ", "")) {
    case "antam":
      return "ANTAM";
    case "ubs":
      return "UBS";
    case "galeri24":
      return "Galeri 24";
    default:
      return key.replace(
        /(^|\s)(\S)/gu,
        (_, space: string, letter: string) =>
          space + letter.toLocaleUpperCase("id-ID"),
      );
  }
}

/** Parse decimal grams without ever converting through floating point. */
export function parseGoldWeight(input: string): number {
  const match = /^(\d+)(?:[.,](\d{1,4}))?$/.exec(input.trim());
  if (!match) throw new RangeError("Gunakan berat hingga empat desimal.");
  const units =
    BigInt(match[1]!) * UNITS_PER_GRAM +
    BigInt((match[2] ?? "").padEnd(4, "0"));
  if (units <= 0n || units > MAX_UNITS) {
    throw new RangeError("Berat harus positif dan dalam batas aman.");
  }
  return Number(units);
}

/** Fixed four-decimal Indonesian display, including empty holdings. */
export function formatGoldWeight(units: number): string {
  if (!Number.isSafeInteger(units) || units < 0) {
    throw new RangeError(
      "Unit berat harus integer nonnegatif dalam batas aman.",
    );
  }
  const value = BigInt(units);
  return `${value / UNITS_PER_GRAM},${String(value % UNITS_PER_GRAM).padStart(4, "0")}`;
}

/** Round once, half up, after multiplying exact units by the price per gram. */
export function goldTransactionAmount(
  units: number,
  pricePerGram: number,
): number {
  if (!Number.isSafeInteger(units) || units <= 0) {
    throw new RangeError("Unit berat harus integer positif dalam batas aman.");
  }
  const price = BigInt(positiveRupiah(pricePerGram));
  const rounded =
    (BigInt(units) * price + UNITS_PER_GRAM / 2n) / UNITS_PER_GRAM;
  return positiveRupiah(rupiahFromBigInt(rounded));
}
