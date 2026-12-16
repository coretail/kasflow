import { assertCalendarDate } from "../domain/calendar";
import { rupiahFromBigInt } from "../domain/money";
import type { InstallmentAllocation, LiabilitySummary } from "./liabilities";

export type DatedUrgency = "overdue" | "today" | "soon" | "scheduled";
export type Urgency = DatedUrgency | "none" | "settled";

export const urgencyLabels: Record<Urgency, string> = {
  overdue: "Lewat tempo",
  today: "Hari ini",
  soon: "Segera",
  scheduled: "Terjadwal",
  none: "Tanpa tempo",
  settled: "Lunas",
};

export const urgencyRank: Record<Urgency, number> = {
  overdue: 0,
  today: 1,
  soon: 2,
  scheduled: 3,
  none: 4,
  settled: 5,
};

/**
 * Whole calendar days from `from` to `to` (negative when `to` is earlier).
 * Both dates are parsed as UTC midnights, so the result is a pure calendar
 * difference independent of the device timezone and daylight saving.
 */
export function calendarDayDifference(from: string, to: string): number {
  assertCalendarDate(from);
  assertCalendarDate(to);
  const parse = (date: string) => {
    const [year, month, day] = date.split("-").map(Number);
    return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1);
  };
  return Math.round((parse(to) - parse(from)) / 86_400_000);
}

/**
 * Urgency of one installment on a Jakarta business date. Settled
 * installments never carry a warning; undated ones are "none". Payment
 * status stays separate: a partially paid overdue installment is both
 * "partial" and "overdue".
 */
export function installmentUrgency(
  item: InstallmentAllocation,
  today: string,
): Urgency {
  if (item.remaining <= 0) return "settled";
  const dueDate = item.row.dueDate;
  if (dueDate === null) return "none";
  const diff = calendarDayDifference(today, dueDate);
  if (diff < 0) return "overdue";
  if (diff === 0) return "today";
  if (diff <= 3) return "soon";
  return "scheduled";
}

export interface ContractBill {
  summary: LiabilitySummary;
  urgency: Urgency;
  installment?: InstallmentAllocation;
  dueDate: string | null;
  installmentRemaining: number;
}

/**
 * The bill view of one contract: its most urgent unsettled installment
 * (earliest within the same urgency class), or its no-due installment.
 */
export function contractBill(
  summary: LiabilitySummary,
  today: string,
): ContractBill {
  const unpaid = summary.result.perInstallment.filter(
    (item) => item.remaining > 0,
  );
  if (unpaid.length === 0) {
    return {
      summary,
      urgency: "settled",
      dueDate: null,
      installmentRemaining: 0,
    };
  }
  const dated = unpaid.filter((item) => item.row.dueDate !== null);
  if (dated.length === 0) {
    const item = unpaid[0] as InstallmentAllocation;
    return {
      summary,
      urgency: "none",
      installment: item,
      dueDate: null,
      installmentRemaining: item.remaining,
    };
  }
  const sorted = dated.toSorted((a, b) => {
    const rankDiff =
      urgencyRank[installmentUrgency(a, today)] -
      urgencyRank[installmentUrgency(b, today)];
    if (rankDiff !== 0) return rankDiff;
    const dateDiff = (a.row.dueDate as string).localeCompare(
      b.row.dueDate as string,
    );
    return dateDiff !== 0 ? dateDiff : a.row.sequence - b.row.sequence;
  });
  const item = sorted[0] as InstallmentAllocation;
  return {
    summary,
    urgency: installmentUrgency(item, today),
    installment: item,
    dueDate: item.row.dueDate,
    installmentRemaining: item.remaining,
  };
}

/** Priority order for the active tab: urgency, then due date, ties broken
 *  deterministically by contract creation time and ID. */
export function sortActiveBills(
  bills: readonly ContractBill[],
): ContractBill[] {
  return bills.toSorted((a, b) => {
    const rankDiff = urgencyRank[a.urgency] - urgencyRank[b.urgency];
    if (rankDiff !== 0) return rankDiff;
    const aDue = a.dueDate ?? "";
    const bDue = b.dueDate ?? "";
    if (aDue !== bDue) return aDue.localeCompare(bDue);
    const createdDiff = a.summary.liability.createdAt.localeCompare(
      b.summary.liability.createdAt,
    );
    return createdDiff !== 0
      ? createdDiff
      : a.summary.liability.id.localeCompare(b.summary.liability.id);
  });
}

export interface PartitionedBills {
  active: ContractBill[];
  settled: ContractBill[];
}

export function partitionBills(
  summaries: readonly LiabilitySummary[],
  today: string,
): PartitionedBills {
  const active: ContractBill[] = [];
  const settled: ContractBill[] = [];
  for (const summary of summaries) {
    const bill = contractBill(summary, today);
    if (bill.urgency === "settled") settled.push(bill);
    else active.push(bill);
  }
  settled.sort(
    (a, b) =>
      b.summary.liability.recordedDate.localeCompare(
        a.summary.liability.recordedDate,
      ) ||
      b.summary.liability.createdAt.localeCompare(
        a.summary.liability.createdAt,
      ) ||
      b.summary.liability.id.localeCompare(a.summary.liability.id),
  );
  return { active: sortActiveBills(active), settled };
}

export type NextBill =
  | { kind: "dated"; bill: ContractBill }
  | { kind: "noDue"; total: number; count: number }
  | { kind: "noDueUnavailable"; count: number }
  | { kind: "none" };

/**
 * Home "next bill" priority: most urgent dated installment first; when no
 * dated schedule exists, the combined total of no-due obligations.
 */
export function summarizeNextBill(
  summaries: readonly LiabilitySummary[],
  today: string,
): NextBill {
  const { active } = partitionBills(summaries, today);
  const dated = active.find((bill) => bill.urgency !== "none");
  if (dated) return { kind: "dated", bill: dated };
  const noDue = active.filter((bill) => bill.urgency === "none");
  if (noDue.length === 0) return { kind: "none" };
  let total = 0n;
  for (const bill of noDue) total += BigInt(bill.summary.remaining);
  try {
    return {
      kind: "noDue",
      total: rupiahFromBigInt(total),
      count: noDue.length,
    };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { kind: "noDueUnavailable", count: noDue.length };
  }
}
