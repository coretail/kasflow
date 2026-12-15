const idr = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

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
  return rupiah(rupiah(total) + rupiah(delta));
}

export function sumRupiah(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total = addRupiah(total, value);
  return total;
}

export function parseRupiah(input: string): number {
  const trimmed = input.trim();
  if (!/^[−-]?(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+)$/.test(trimmed)) {
    throw new RangeError("Gunakan angka Rupiah tanpa pecahan.");
  }
  return rupiah(Number(trimmed.replace("−", "-").replaceAll(".", "")));
}

export function formatRupiah(value: number): string {
  return idr.format(rupiah(value)).replace(/\s/gu, "");
}
