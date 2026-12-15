// @vitest-environment node
import { expect, it } from "vitest";
import { reportPeriod } from "./calendar";
import {
  accountBalance,
  actualBalances,
  cashFlowBuckets,
  periodCashFlow,
  validatePostingDate,
  type CashTransaction,
} from "./cash-flow";
import { reconciliation } from "./fixtures/reconciliation";
import {
  balanceAfterLiabilities,
  splitInstallments,
  summarizeBills,
} from "./installments";

const date = "2026-12-31";
const december = reportPeriod("monthly", date);
const source = {
  id: "synthetic-a",
  openingDate: "2026-12-01",
  openingBalance: 1_000_000,
};
const target = {
  id: "synthetic-b",
  openingDate: "2026-12-03",
  openingBalance: 100_000,
};

function event(
  kind: CashTransaction["kind"],
  amount: number,
  posted = date,
): CashTransaction {
  return { kind, amount, date: posted, fee: 0, accountId: source.id };
}

it("AC01 computes the actual balance and cash flow without counting opening balance as income", () => {
  const events = [
    event("income", 500_000, "2026-12-01"),
    event("expense", 200_000),
  ];
  expect(actualBalances([source], events, date).total).toBe(1_300_000);
  expect(periodCashFlow(events, december)).toMatchObject({
    income: 500_000,
    expense: 200_000,
    inflow: 500_000,
    outflow: 200_000,
    net: 300_000,
  });
});

it("AC03 moves principal between accounts and counts the fee once as expense", () => {
  const transfer = {
    ...event("transfer", 500_000),
    destinationId: target.id,
    fee: 2_500,
  };
  const balances = actualBalances([source, target], [transfer], date);
  expect(balances.byAccount.get(source.id)).toBe(497_500);
  expect(balances.byAccount.get(target.id)).toBe(600_000);
  expect(balances.total).toBe(1_097_500);
  expect(periodCashFlow([transfer], december)).toMatchObject({
    income: 0,
    expense: 2_500,
    transferFees: 2_500,
    inflow: 0,
    outflow: 2_500,
    net: -2_500,
  });
  expect(periodCashFlow([{ ...transfer, fee: 0 }], december).net).toBe(0);
  expect(() => actualBalances([source], [transfer], date)).toThrow(
    "Rekening transaksi tidak ditemukan",
  );
  expect(() =>
    actualBalances([source], [{ ...transfer, destinationId: source.id }], date),
  ).toThrow(RangeError);
  expect(() =>
    actualBalances(
      [source, target],
      [{ ...transfer, date: "2026-12-02" }],
      date,
    ),
  ).toThrow("tanggal awal rekening");
});

it("separates financing and investment from income and expense", () => {
  const events = [
    event("loan_in", 100),
    event("repayment", 25),
    event("gold_buy", 75),
    event("gold_sell", 50),
  ];
  expect(periodCashFlow(events, december)).toEqual({
    income: 0,
    expense: 0,
    transferFees: 0,
    financingIn: 100,
    financingOut: 25,
    investmentIn: 50,
    investmentOut: 75,
    inflow: 150,
    outflow: 100,
    net: 50,
  });
  expect(actualBalances([source], events, date).total).toBe(
    source.openingBalance + 50,
  );
});

it("keeps negative balances, skips future cash in actual balances and rejects invalid posting dates", () => {
  const events = [
    event("expense", 1_100_000),
    event("income", 500_000, "2027-01-01"),
  ];
  const balances = actualBalances([source], events, date);
  expect(balances.total).toBe(-100_000);
  expect(balances.negativeAccountIds).toEqual([source.id]);
  expect(() => validatePostingDate("2027-01-01", date, [source])).toThrow(
    "masa depan",
  );
  expect(() => validatePostingDate("2026-11-30", date, [source])).toThrow(
    "tanggal awal rekening",
  );
  expect(() =>
    actualBalances(
      [{ ...source, openingBalance: Number.MAX_SAFE_INTEGER }],
      [event("income", 1)],
      date,
    ),
  ).toThrow(RangeError);
});

it("computes boundary balances independently of transaction read order", () => {
  const expense = event("expense", 1);
  const income = event("income", 1);
  for (const rows of [
    [expense, income],
    [income, expense],
  ]) {
    const atMax = { ...source, openingBalance: Number.MAX_SAFE_INTEGER };
    const atMin = { ...source, openingBalance: Number.MIN_SAFE_INTEGER };
    expect(actualBalances([atMax], rows, date).total).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(actualBalances([atMin], rows, date).total).toBe(
      Number.MIN_SAFE_INTEGER,
    );
    expect(accountBalance(atMax, rows, date)).toBe(Number.MAX_SAFE_INTEGER);
    expect(accountBalance(atMin, rows, date)).toBe(Number.MIN_SAFE_INTEGER);
  }
});

it("rejects only final amounts outside the safe range, per account and combined", () => {
  const atMax = { ...source, openingBalance: Number.MAX_SAFE_INTEGER };
  const atMin = { ...source, openingBalance: Number.MIN_SAFE_INTEGER };
  expect(() => actualBalances([atMax], [event("income", 1)], date)).toThrow(
    RangeError,
  );
  expect(() => actualBalances([atMin], [event("expense", 1)], date)).toThrow(
    RangeError,
  );
  expect(() =>
    actualBalances([atMax, { ...target, openingBalance: 1 }], [], date),
  ).toThrow(RangeError);
  // Combined total is also accumulated at full precision: the order of the
  // per-account balances must not matter when they cancel out.
  const cancelling = [
    atMax,
    { ...target, openingBalance: Number.MAX_SAFE_INTEGER },
    {
      id: "synthetic-c",
      openingDate: "2026-12-01",
      openingBalance: Number.MIN_SAFE_INTEGER,
    },
  ];
  expect(actualBalances(cancelling, [], date).total).toBe(
    Number.MAX_SAFE_INTEGER,
  );
  expect(() =>
    periodCashFlow(
      [event("income", Number.MAX_SAFE_INTEGER), event("income", 1)],
      december,
    ),
  ).toThrow(RangeError);
});

it("posts a transfer debit beyond the safe range when both final balances fit", () => {
  const atMax = { ...source, openingBalance: Number.MAX_SAFE_INTEGER };
  const empty = { ...target, openingBalance: 0 };
  const transfer = {
    ...event("transfer", Number.MAX_SAFE_INTEGER),
    destinationId: target.id,
    fee: 1,
  };
  const balances = actualBalances([atMax, empty], [transfer], date);
  expect(balances.byAccount.get(source.id)).toBe(-1);
  expect(balances.byAccount.get(target.id)).toBe(Number.MAX_SAFE_INTEGER);
  expect(balances.total).toBe(Number.MAX_SAFE_INTEGER - 1);
});

it("fills empty daily and monthly chart buckets, including a week across years", () => {
  const events = [event("income", 10), event("expense", 4, "2027-01-01")];
  const week = cashFlowBuckets(events, reportPeriod("weekly", "2027-01-01"));
  expect(week.map(({ date: day, net }) => [day, net])).toEqual([
    ["2026-12-28", 0],
    ["2026-12-29", 0],
    ["2026-12-30", 0],
    ["2026-12-31", 10],
    ["2027-01-01", -4],
    ["2027-01-02", 0],
    ["2027-01-03", 0],
  ]);
  const year = cashFlowBuckets(events, reportPeriod("yearly", "2026-08-15"));
  expect(year).toHaveLength(12);
  expect(year[0]).toMatchObject({ date: "2026-01-01", net: 0 });
  expect(year[11]).toMatchObject({ date: "2026-12-01", net: 10 });
  expect(
    cashFlowBuckets([], reportPeriod("monthly", "2028-02-29")),
  ).toHaveLength(29);
  expect(() =>
    periodCashFlow(events, { start: date, end: "2026-12-01" }),
  ).toThrow(RangeError);
});

it("AC07 preserves the 31st as the monthly anchor and adds the remainder to the final installment", () => {
  expect(splitInstallments(100_000, 3, "2028-01-31")).toEqual([
    { sequence: 1, amount: 33_333, dueDate: "2028-01-31" },
    { sequence: 2, amount: 33_333, dueDate: "2028-02-29" },
    { sequence: 3, amount: 33_334, dueDate: "2028-03-31" },
  ]);
  expect(splitInstallments(100_000, 3, "2027-01-31")[1]?.dueDate).toBe(
    "2027-02-28",
  );
  expect(
    splitInstallments(Number.MAX_SAFE_INTEGER, 2, "2026-01-01").map(
      (row) => row.amount,
    ),
  ).toEqual([4_503_599_627_370_495, 4_503_599_627_370_496]);
  expect(splitInstallments(500, 1, null)).toEqual([
    { sequence: 1, amount: 500, dueDate: null },
  ]);
  expect(() => splitInstallments(100, 101, "2028-01-31")).toThrow(RangeError);
  expect(() => splitInstallments(100, 2, null)).toThrow(RangeError);
  expect(() => splitInstallments(500, 0, "2026-01-01")).toThrow(RangeError);
});

it("AC09 uses the payment date for cash and the due date for bills", () => {
  const payment = event("repayment", 400_000, "2026-12-30");
  const installments = [
    { dueDate: "2027-01-05", amount: 400_000, remaining: 0 },
    { dueDate: null, amount: 100_000, remaining: 100_000 },
  ];
  const january = reportPeriod("monthly", "2027-01-01");
  expect(periodCashFlow([payment], december).outflow).toBe(400_000);
  expect(periodCashFlow([payment], january).outflow).toBe(0);
  expect(summarizeBills(installments, december)).toEqual({
    outstanding: 100_000,
    scheduledInPeriod: 0,
    remainingInPeriod: 0,
  });
  expect(summarizeBills(installments, january)).toEqual({
    outstanding: 100_000,
    scheduledInPeriod: 400_000,
    remainingInPeriod: 0,
  });
  expect(actualBalances([source], [payment], date).total).toBe(600_000);
});

it("matches the shared reconciliation example in the specification", () => {
  const {
    accounts,
    transactions,
    installments,
    today,
    expected,
    payLaterTotal,
  } = reconciliation;
  const period = reportPeriod("monthly", today);
  const actual = actualBalances(accounts, transactions, today).total;
  const cash = periodCashFlow(transactions, period);
  const bills = summarizeBills(installments, period);
  const scheduled = splitInstallments(payLaterTotal, 3, "2026-12-05");
  expect(scheduled.map(({ dueDate, amount }) => ({ dueDate, amount }))).toEqual(
    installments.map(({ dueDate, amount }) => ({ dueDate, amount })),
  );
  expect(actual).toBe(expected.actualBalance);
  expect(bills.outstanding).toBe(expected.outstanding);
  expect(balanceAfterLiabilities(actual, bills.outstanding)).toBe(
    expected.balanceAfterLiabilities,
  );
  expect(cash.net).toBe(expected.net);
  expect(bills).toMatchObject({
    scheduledInPeriod: 400_000,
    remainingInPeriod: 0,
  });
});
