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
import {
  balanceAfterLiabilities,
  summarizeBills,
} from "../domain/installments";
import { rupiahFromBigInt } from "../domain/money";
import { summarizeLiability } from "../liabilities/liabilities";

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
  scheduled: number;
  remaining: number;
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
  const liability = attempt(() => {
    const summaries = profile.liabilities.map((row) =>
      summarizeLiability(
        row,
        profile.installments,
        profile.payments,
        profile.transactions,
      ),
    );
    return summarizeBills(
      summaries.flatMap((summary) =>
        summary.result.perInstallment.map((item) => ({
          dueDate: item.row.dueDate,
          amount: item.row.amount,
          remaining: item.remaining,
        })),
      ),
      period,
    );
  });
  const actual = balance.value;
  const dues = liability.value;
  const after =
    actual !== null && dues !== null
      ? attempt(() => balanceAfterLiabilities(actual, dues.outstanding))
      : { value: null, overflow: false };
  const flow = attempt(() => periodCashFlow(profile.transactions, period));
  const buckets = attempt(() => cashFlowBuckets(profile.transactions, period));
  const categories = attempt(() =>
    reportCategories(profile.transactions, profile.categories, period),
  );

  return {
    today: {
      date: today,
      actualBalance: actual,
      activeObligations: dues?.outstanding ?? null,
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
        dues === null
          ? null
          : {
              scheduled: dues.scheduledInPeriod,
              remaining: dues.remainingInPeriod,
            },
      categories: categories.value,
    },
    overflow: {
      actualBalance: balance.overflow,
      activeObligations: liability.overflow,
      balanceAfterObligations: after.overflow,
      cashFlow: flow.overflow,
      buckets: buckets.overflow,
      bills: liability.overflow,
      categories: categories.overflow,
    },
  };
}
