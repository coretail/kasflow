import type { Profile } from "../accounts/accounts";
import {
  assertCalendarDate,
  moveReportPeriod,
  reportPeriod,
  withinRange,
  type ReportPeriod,
} from "../domain/calendar";
import {
  actualBalances,
  cashFlowBuckets,
  periodCashFlow,
} from "../domain/cash-flow";
import { balanceAfterLiabilities, billTotals } from "../domain/installments";
import { rupiahFromBigInt } from "../domain/money";
import {
  allocatePaymentsFromLedger,
  liabilityLedger,
} from "../liabilities/liabilities";

export interface ReportCashFlow {
  income: number;
  expense: number;
  financingIn: number;
  financingOut: number;
  investmentIn: number;
  investmentOut: number;
  transferFees: number;
  inflow: number;
  outflow: number;
  net: number;
}

export interface ReportBucket extends ReportCashFlow {
  date: string;
}

export interface ReportCategory {
  categoryId: string | null;
  name: string;
  archived: boolean;
  amount: number;
  percent: number | null;
}

export interface ReportBills {
  scheduled: number | null;
  remaining: number | null;
}

export interface ReportSummary {
  today: {
    date: string;
    actualBalance: number | null;
    activeObligations: number | null;
    balanceAfterObligations: number | null;
  };
  period: {
    period: ReportPeriod;
    navigation: {
      previous: ReportPeriod;
      next: ReportPeriod;
      current: ReportPeriod;
    };
    cashFlow: ReportCashFlow | null;
    buckets: ReportBucket[] | null;
    bills: ReportBills | null;
    categories: ReportCategory[] | null;
  };
  overflow: {
    actualBalance: boolean;
    activeObligations: boolean;
    balanceAfterObligations: boolean;
    cashFlow: boolean;
    buckets: boolean;
    bills: boolean;
    billsScheduled: boolean;
    billsRemaining: boolean;
    categories: boolean;
  };
}

interface Attempt<T> {
  value: T | null;
  overflow: boolean;
}

function attempt<T>(compute: () => T): Attempt<T> {
  try {
    return { value: compute(), overflow: false };
  } catch (error) {
    if (error instanceof RangeError) return { value: null, overflow: true };
    throw error;
  }
}

function percentOf(amount: bigint, total: bigint): number | null {
  if (total === 0n) return null;
  const scaled = amount * 10_000n;
  const rounded = (scaled + total / 2n) / total;
  return Number(rounded) / 100;
}

function reportCategories(
  transactions: Profile["transactions"],
  categories: Profile["categories"],
  period: ReportPeriod,
): ReportCategory[] {
  const byId = new Map(categories.map((row) => [row.id, row]));
  const admin = categories.find(
    (row) => row.kind === "expense" && row.systemKey === "admin_fee",
  );
  const amounts = new Map<string | null, bigint>();

  function add(categoryId: string | null, amount: number) {
    if (amount === 0) return;
    amounts.set(categoryId, (amounts.get(categoryId) ?? 0n) + BigInt(amount));
  }

  for (const transaction of transactions) {
    assertCalendarDate(transaction.date);
    if (!withinRange(transaction.date, period)) continue;
    if (transaction.kind === "expense") {
      add(transaction.categoryId, transaction.amount);
    } else if (transaction.kind === "transfer") {
      add(admin?.id ?? null, transaction.fee);
    }
  }

  let total = 0n;
  for (const amount of amounts.values()) total += amount;

  const rows = [...amounts].map(([categoryId, amount]) => {
    const category = categoryId === null ? undefined : byId.get(categoryId);
    return {
      categoryId,
      name:
        category?.name ??
        (categoryId === null ? "Biaya admin" : "Kategori tidak dikenal"),
      archived:
        category?.archivedAt !== null && category?.archivedAt !== undefined,
      amount,
      percent: percentOf(amount, total),
    };
  });

  rows.sort(
    (left, right) =>
      (left.amount === right.amount
        ? 0
        : left.amount > right.amount
          ? -1
          : 1) ||
      left.name.localeCompare(right.name, "id-ID") ||
      (left.categoryId ?? "").localeCompare(right.categoryId ?? ""),
  );

  return rows.map((row) => ({
    ...row,
    amount: rupiahFromBigInt(row.amount),
  }));
}

function transactionsThrough(
  transactions: Profile["transactions"],
  today: string,
): Profile["transactions"] {
  return transactions.filter((transaction) => {
    assertCalendarDate(transaction.date);
    return transaction.date <= today;
  });
}

function reportLiabilityRows(profile: Profile, today: string) {
  const ledger = liabilityLedger(
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  const rows: { dueDate: string | null; amount: number; remaining: number }[] =
    [];
  for (const liability of profile.liabilities) {
    if (liability.recordedDate > today) continue;
    const result = allocatePaymentsFromLedger(liability, ledger, {
      asOf: today,
    });
    for (const item of result.perInstallment) {
      rows.push({
        dueDate: item.row.dueDate,
        amount: item.row.amount,
        remaining: item.remaining,
      });
    }
  }
  return rows;
}

export function reportSummary(
  profile: Profile,
  period: ReportPeriod,
  today: string,
): ReportSummary {
  assertCalendarDate(today);
  const bounds = reportPeriod(period.kind, period.start);
  if (bounds.start !== period.start || bounds.end !== period.end) {
    throw new RangeError("Batas periode laporan tidak sesuai jenisnya.");
  }

  const balance = attempt(
    () => actualBalances(profile.accounts, profile.transactions, today).total,
  );
  const rowsAttempt = attempt(() => reportLiabilityRows(profile, today));
  const rows = rowsAttempt.value;
  const totalsAttempt =
    rows === null
      ? { value: null, overflow: false }
      : attempt(() => billTotals(rows, period));
  const totals = totalsAttempt.value;
  const obligationAttempt =
    totals === null
      ? { value: null, overflow: false }
      : attempt(() => rupiahFromBigInt(totals.outstanding));
  const scheduledAttempt =
    totals === null
      ? { value: null, overflow: false }
      : attempt(() => rupiahFromBigInt(totals.scheduledInPeriod));
  const remainingAttempt =
    totals === null
      ? { value: null, overflow: false }
      : attempt(() => rupiahFromBigInt(totals.remainingInPeriod));
  const actual = balance.value;
  const obligations = obligationAttempt.value;
  const after =
    actual !== null && obligations !== null
      ? attempt(() => balanceAfterLiabilities(actual, obligations))
      : { value: null, overflow: false };
  const activeOverflow =
    rowsAttempt.overflow ||
    totalsAttempt.overflow ||
    obligationAttempt.overflow;
  const scheduledOverflow =
    rowsAttempt.overflow || totalsAttempt.overflow || scheduledAttempt.overflow;
  const remainingOverflow =
    rowsAttempt.overflow || totalsAttempt.overflow || remainingAttempt.overflow;
  const billsOverflow = scheduledOverflow || remainingOverflow;
  const flow = attempt(() =>
    periodCashFlow(transactionsThrough(profile.transactions, today), period),
  );
  const buckets = attempt(() =>
    cashFlowBuckets(transactionsThrough(profile.transactions, today), period),
  );
  const categories = attempt(() =>
    reportCategories(
      transactionsThrough(profile.transactions, today),
      profile.categories,
      period,
    ),
  );

  return {
    today: {
      date: today,
      actualBalance: actual,
      activeObligations: obligations,
      balanceAfterObligations: after.value,
    },
    period: {
      period,
      navigation: {
        previous: moveReportPeriod(period, -1),
        next: moveReportPeriod(period, 1),
        current: reportPeriod(period.kind, today),
      },
      cashFlow: flow.value,
      buckets: buckets.value,
      bills:
        totals === null
          ? null
          : {
              scheduled: scheduledAttempt.value,
              remaining: remainingAttempt.value,
            },
      categories: categories.value,
    },
    overflow: {
      actualBalance: balance.overflow,
      activeObligations: activeOverflow,
      balanceAfterObligations: after.overflow,
      cashFlow: flow.overflow,
      buckets: buckets.overflow,
      bills: billsOverflow,
      billsScheduled: scheduledOverflow,
      billsRemaining: remainingOverflow,
      categories: categories.overflow,
    },
  };
}
