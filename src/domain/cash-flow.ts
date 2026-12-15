import {
  addCalendarDays,
  addCalendarMonths,
  assertCalendarDate,
  assertDateRange,
  reportPeriod,
  withinRange,
  type DateRange,
  type ReportPeriod,
} from "./calendar";
import {
  bigintRupiah,
  nonnegativeRupiah,
  positiveRupiah,
  rupiahFromBigInt,
} from "./money";

const cashGroup = {
  income: "income",
  expense: "expense",
  loan_in: "financingIn",
  repayment: "financingOut",
  gold_sell: "investmentIn",
  gold_buy: "investmentOut",
} as const;

export interface CashTransaction {
  kind: keyof typeof cashGroup | "transfer";
  date: string;
  amount: number;
  fee: number;
  accountId: string;
  destinationId?: string | null;
  /** Present on stored rows; used only to make iteration deterministic. */
  id?: string;
  createdAt?: string;
}

/**
 * Chronological order shared by every balance computation: posting date,
 * then creation time, then ID. Stored rows always carry both metadata
 * fields; preview rows get the values the commit will store (see
 * cashImpact). Balances themselves are accumulated with exact BigInt
 * arithmetic and checked only at the end, so the result cannot depend on
 * the order in which IndexedDB happened to return the rows.
 */
function compareTransactions(
  left: CashTransaction,
  right: CashTransaction,
): number {
  return (
    left.date.localeCompare(right.date) ||
    (left.createdAt ?? "").localeCompare(right.createdAt ?? "") ||
    (left.id ?? "").localeCompare(right.id ?? "")
  );
}

export interface OpeningBalance {
  id: string;
  openingDate: string;
  openingBalance: number;
}

function emptyCashFlowGroups() {
  return {
    income: 0n,
    expense: 0n,
    financingIn: 0n,
    financingOut: 0n,
    investmentIn: 0n,
    investmentOut: 0n,
    transferFees: 0n,
  };
}

type CashFlowGroups = ReturnType<typeof emptyCashFlowGroups>;

function totals(groups: CashFlowGroups) {
  const inflow = groups.income + groups.financingIn + groups.investmentIn;
  const outflow = groups.expense + groups.financingOut + groups.investmentOut;
  return {
    income: rupiahFromBigInt(groups.income),
    expense: rupiahFromBigInt(groups.expense),
    financingIn: rupiahFromBigInt(groups.financingIn),
    financingOut: rupiahFromBigInt(groups.financingOut),
    investmentIn: rupiahFromBigInt(groups.investmentIn),
    investmentOut: rupiahFromBigInt(groups.investmentOut),
    transferFees: rupiahFromBigInt(groups.transferFees),
    inflow: rupiahFromBigInt(inflow),
    outflow: rupiahFromBigInt(outflow),
    net: rupiahFromBigInt(inflow - outflow),
  };
}

function transferDestination(transaction: CashTransaction): string {
  const { destinationId } = transaction;
  if (!destinationId || destinationId === transaction.accountId) {
    throw new RangeError(
      "Rekening tujuan transfer harus berbeda dari rekening asal.",
    );
  }
  return destinationId;
}

function checkedAmount(transaction: CashTransaction): number {
  const amount = positiveRupiah(transaction.amount);
  if (transaction.kind !== "transfer" && transaction.fee !== 0) {
    throw new RangeError("Biaya hanya berlaku untuk transfer.");
  }
  return amount;
}

function cashPostings(transaction: CashTransaction): [string, bigint][] {
  const amount = checkedAmount(transaction);
  if (transaction.kind === "transfer") {
    const destinationId = transferDestination(transaction);
    const debit =
      bigintRupiah(amount) + bigintRupiah(nonnegativeRupiah(transaction.fee));
    return [
      [transaction.accountId, -debit],
      [destinationId, bigintRupiah(amount)],
    ];
  }
  const group = cashGroup[transaction.kind];
  const isInflow =
    group === "income" || group === "financingIn" || group === "investmentIn";
  const value = bigintRupiah(amount);
  return [[transaction.accountId, isInflow ? value : -value]];
}

export function validatePostingDate(
  date: string,
  today: string,
  accounts: readonly OpeningBalance[],
): void {
  assertCalendarDate(date);
  assertCalendarDate(today);
  if (date > today)
    throw new RangeError("Tanggal transaksi tidak boleh di masa depan.");
  for (const account of accounts) {
    assertCalendarDate(account.openingDate);
    if (date < account.openingDate)
      throw new RangeError(
        "Tanggal transaksi mendahului tanggal awal rekening.",
      );
  }
}

export function actualBalances(
  accounts: readonly OpeningBalance[],
  transactions: readonly CashTransaction[],
  today: string,
) {
  assertCalendarDate(today);
  const openings = new Map<string, OpeningBalance>();
  const balances = new Map<string, bigint>();
  for (const account of accounts) {
    assertCalendarDate(account.openingDate);
    const amount = bigintRupiah(account.openingBalance);
    if (openings.has(account.id)) throw new RangeError("Rekening duplikat.");
    openings.set(account.id, account);
    if (account.openingDate <= today) balances.set(account.id, amount);
  }

  function post(accountId: string, date: string, delta: bigint) {
    const account = openings.get(accountId);
    if (!account) throw new RangeError("Rekening transaksi tidak ditemukan.");
    validatePostingDate(date, today, [account]);
    balances.set(accountId, (balances.get(accountId) ?? 0n) + delta);
  }

  for (const transaction of transactions.toSorted(compareTransactions)) {
    assertCalendarDate(transaction.date);
    if (transaction.date > today) continue;

    for (const [id, delta] of cashPostings(transaction))
      post(id, transaction.date, delta);
  }

  // Only the final per-account balances and their combined total must fit
  // the safe range; cancelling postings may pass through wider values.
  const byAccount = new Map<string, number>();
  let total = 0n;
  for (const [id, balance] of balances) {
    byAccount.set(id, rupiahFromBigInt(balance));
    total += balance;
  }

  return {
    byAccount,
    total: rupiahFromBigInt(total),
    negativeAccountIds: [...byAccount]
      .filter(([, value]) => value < 0)
      .map(([id]) => id),
  };
}

export function accountBalance(
  account: OpeningBalance,
  transactions: readonly CashTransaction[],
  today: string,
): number {
  assertCalendarDate(today);
  assertCalendarDate(account.openingDate);
  let balance =
    account.openingDate <= today ? bigintRupiah(account.openingBalance) : 0n;
  for (const transaction of transactions.toSorted(compareTransactions)) {
    assertCalendarDate(transaction.date);
    if (transaction.date > today) continue;
    const posting = cashPostings(transaction).find(([id]) => id === account.id);
    if (!posting) continue;
    validatePostingDate(transaction.date, today, [account]);
    balance += posting[1];
  }
  return rupiahFromBigInt(balance);
}

function applyToGroups(groups: CashFlowGroups, transaction: CashTransaction) {
  const amount = checkedAmount(transaction);
  if (transaction.kind === "transfer") {
    transferDestination(transaction);
    const fee = bigintRupiah(nonnegativeRupiah(transaction.fee));
    groups.transferFees += fee;
    groups.expense += fee;
  } else {
    const group = cashGroup[transaction.kind];
    groups[group] += bigintRupiah(amount);
  }
}

export function periodCashFlow(
  transactions: readonly CashTransaction[],
  range: DateRange,
) {
  assertDateRange(range);
  const groups = emptyCashFlowGroups();
  for (const transaction of transactions) {
    assertCalendarDate(transaction.date);
    if (withinRange(transaction.date, range))
      applyToGroups(groups, transaction);
  }
  return totals(groups);
}

export function cashFlowBuckets(
  transactions: readonly CashTransaction[],
  period: ReportPeriod,
) {
  const bounds = reportPeriod(period.kind, period.start);
  if (bounds.start !== period.start || bounds.end !== period.end) {
    throw new RangeError("Batas periode laporan tidak sesuai jenisnya.");
  }
  const monthly = period.kind === "yearly";
  const buckets = new Map<string, CashFlowGroups>();
  let date = period.start;
  for (;;) {
    buckets.set(date, emptyCashFlowGroups());
    if (
      monthly
        ? date.slice(0, 7) === period.end.slice(0, 7)
        : date === period.end
    )
      break;
    date = monthly ? addCalendarMonths(date, 1) : addCalendarDays(date, 1);
  }
  for (const transaction of transactions) {
    assertCalendarDate(transaction.date);
    if (!withinRange(transaction.date, period)) continue;
    const key = monthly
      ? `${transaction.date.slice(0, 7)}-01`
      : transaction.date;
    const bucket = buckets.get(key);
    if (!bucket) throw new RangeError("Tanggal tidak memiliki titik laporan.");
    applyToGroups(bucket, transaction);
  }
  return [...buckets].map(([date, groups]) => ({ date, ...totals(groups) }));
}
