import {
  addCalendarMonths,
  assertDateRange,
  assertCalendarDate,
  withinRange,
  type DateRange,
} from "./calendar";
import {
  addRupiah,
  nonnegativeRupiah,
  positiveRupiah,
  rupiah,
  rupiahFromBigInt,
} from "./money";

export interface Installment {
  sequence: number;
  amount: number;
  dueDate: string | null;
}

export function splitInstallments(
  total: number,
  term: number,
  firstDueDate: string | null,
): Installment[] {
  positiveRupiah(total);
  if (!Number.isSafeInteger(term) || term < 1 || term > total) {
    throw new RangeError(
      "Tenor harus positif dan setiap cicilan minimal satu Rupiah.",
    );
  }
  if (firstDueDate === null) {
    if (term !== 1)
      throw new RangeError("Cicilan tanpa tanggal hanya boleh berjumlah satu.");
    return [{ sequence: 1, amount: total, dueDate: null }];
  }
  // Validate the final date before allocating the array. This also bounds the schedule length.
  addCalendarMonths(firstDueDate, term - 1);
  const regular = Number(BigInt(total) / BigInt(term));
  const remainder = Number(BigInt(total) % BigInt(term));
  return Array.from({ length: term }, (_, index) => ({
    sequence: index + 1,
    amount: index + 1 === term ? addRupiah(regular, remainder) : regular,
    dueDate: addCalendarMonths(firstDueDate, index),
  }));
}

export interface InstallmentBalance {
  dueDate: string | null;
  amount: number;
  remaining: number;
}

export interface BillTotals {
  outstanding: bigint;
  scheduledInPeriod: bigint;
  remainingInPeriod: bigint;
}

// The caller supplies remaining amounts as of today, after applying any payments.
export function billTotals(
  installments: readonly InstallmentBalance[],
  period: DateRange,
): BillTotals {
  assertDateRange(period);
  let outstanding = 0n;
  let scheduledInPeriod = 0n;
  let remainingInPeriod = 0n;
  for (const { dueDate, amount, remaining } of installments) {
    positiveRupiah(amount);
    if (nonnegativeRupiah(remaining) > amount)
      throw new RangeError("Sisa tidak boleh melebihi nominal cicilan.");
    outstanding += BigInt(remaining);
    if (dueDate === null) continue;
    assertCalendarDate(dueDate);
    if (!withinRange(dueDate, period)) continue;
    scheduledInPeriod += BigInt(amount);
    remainingInPeriod += BigInt(remaining);
  }
  return { outstanding, scheduledInPeriod, remainingInPeriod };
}

export function summarizeBills(
  installments: readonly InstallmentBalance[],
  period: DateRange,
) {
  const totals = billTotals(installments, period);
  return {
    outstanding: rupiahFromBigInt(totals.outstanding),
    scheduledInPeriod: rupiahFromBigInt(totals.scheduledInPeriod),
    remainingInPeriod: rupiahFromBigInt(totals.remainingInPeriod),
  };
}

export function balanceAfterLiabilities(
  balance: number,
  outstanding: number,
): number {
  return addRupiah(rupiah(balance), -nonnegativeRupiah(outstanding));
}
