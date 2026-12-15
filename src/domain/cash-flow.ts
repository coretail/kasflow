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
  addRupiah,
  nonnegativeRupiah,
  positiveRupiah,
  rupiah,
  sumRupiah,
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
}

export interface OpeningBalance {
  id: string;
  openingDate: string;
  openingBalance: number;
}

const moneyIn = ["income", "financingIn", "investmentIn"] as const;
const moneyOut = ["expense", "financingOut", "investmentOut"] as const;

function emptyCashFlow() {
  return {
    income: 0,
    expense: 0,
    financingIn: 0,
    financingOut: 0,
    investmentIn: 0,
    investmentOut: 0,
    transferFees: 0,
  };
}

type CashFlowGroups = ReturnType<typeof emptyCashFlow>;

function totals(groups: CashFlowGroups) {
  const inflow = sumRupiah(moneyIn.map((group) => groups[group]));
  const outflow = sumRupiah(moneyOut.map((group) => groups[group]));
  return { ...groups, inflow, outflow, net: addRupiah(inflow, -outflow) };
}

function transferDetails(transaction: CashTransaction) {
  const { destinationId } = transaction;
  if (!destinationId || destinationId === transaction.accountId) {
    throw new RangeError(
      "Rekening tujuan transfer harus berbeda dari rekening asal.",
    );
  }
  return {
    destinationId,
    debit: addRupiah(transaction.amount, nonnegativeRupiah(transaction.fee)),
  };
}

function checkedAmount(transaction: CashTransaction): number {
  const amount = positiveRupiah(transaction.amount);
  if (transaction.kind !== "transfer" && transaction.fee !== 0) {
    throw new RangeError("Biaya hanya berlaku untuk transfer.");
  }
  return amount;
}

function cashPostings(transaction: CashTransaction): [string, number][] {
  const amount = checkedAmount(transaction);
  if (transaction.kind === "transfer") {
    const { debit, destinationId } = transferDetails(transaction);
    return [
      [transaction.accountId, -debit],
      [destinationId, amount],
    ];
  }
  const group = cashGroup[transaction.kind];
  const isInflow =
    group === "income" || group === "financingIn" || group === "investmentIn";
  return [[transaction.accountId, isInflow ? amount : -amount]];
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
  const byAccount = new Map<string, number>();
  for (const account of accounts) {
    assertCalendarDate(account.openingDate);
    const amount = rupiah(account.openingBalance);
    if (openings.has(account.id)) throw new RangeError("Rekening duplikat.");
    openings.set(account.id, account);
    if (account.openingDate <= today) byAccount.set(account.id, amount);
  }

  function post(accountId: string, date: string, delta: number) {
    const account = openings.get(accountId);
    if (!account) throw new RangeError("Rekening transaksi tidak ditemukan.");
    validatePostingDate(date, today, [account]);
    byAccount.set(accountId, addRupiah(byAccount.get(accountId) ?? 0, delta));
  }

  for (const transaction of transactions.toSorted((a, b) =>
    a.date.localeCompare(b.date),
  )) {
    assertCalendarDate(transaction.date);
    if (transaction.date > today) continue;

    for (const [id, delta] of cashPostings(transaction))
      post(id, transaction.date, delta);
  }

  return {
    byAccount,
    total: sumRupiah(byAccount.values()),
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
    account.openingDate <= today ? rupiah(account.openingBalance) : 0;
  for (const transaction of transactions.toSorted((a, b) =>
    a.date.localeCompare(b.date),
  )) {
    assertCalendarDate(transaction.date);
    if (transaction.date > today) continue;
    const posting = cashPostings(transaction).find(([id]) => id === account.id);
    if (!posting) continue;
    validatePostingDate(transaction.date, today, [account]);
    balance = addRupiah(balance, posting[1]);
  }
  return balance;
}

function applyToGroups(groups: CashFlowGroups, transaction: CashTransaction) {
  const amount = checkedAmount(transaction);
  if (transaction.kind === "transfer") {
    transferDetails(transaction);
    groups.transferFees = addRupiah(groups.transferFees, transaction.fee);
    groups.expense = addRupiah(groups.expense, transaction.fee);
  } else {
    const group = cashGroup[transaction.kind];
    groups[group] = addRupiah(groups[group], amount);
  }
}

export function periodCashFlow(
  transactions: readonly CashTransaction[],
  range: DateRange,
) {
  assertDateRange(range);
  const groups = emptyCashFlow();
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
    buckets.set(date, emptyCashFlow());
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
