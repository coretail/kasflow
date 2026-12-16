import { expect, it } from "vitest";
import { periodCashFlow } from "../domain/cash-flow";
import {
  allocatePayments,
  summarizeLiability,
  type InstallmentRow,
  type Liability,
  type PaymentRow,
  type Transaction,
} from "./liabilities";
import {
  calendarDayDifference,
  contractBill,
  installmentUrgency,
  partitionBills,
  sortActiveBills,
  summarizeNextBill,
} from "./due-dates";

const liabilityId = "22222222-2222-4222-8222-222222222222";
const accountId = "11111111-1111-4111-8111-111111111111";

function makeLiability(overrides: Partial<Liability> = {}): Liability {
  return {
    id: liabilityId,
    kind: "paylater",
    origin: "new",
    party: "SPayLater",
    title: "Belanja ponsel",
    recordedDate: "2027-01-01",
    totalDue: 1_200_000,
    term: 3,
    firstDueDate: "2027-01-15",
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    revision: 1,
    ...overrides,
  };
}

function row(
  sequence: number,
  dueDate: string | null,
  amount = 400_000,
): InstallmentRow {
  return {
    id: `00000000-0000-4000-8000-00000000000${sequence}`,
    liabilityId,
    sequence,
    dueDate,
    amount,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    revision: 1,
  };
}

let counter = 100;
function pay(
  amount: number,
  date: string,
  liabilityRef = liabilityId,
): { payment: PaymentRow; transaction: Transaction } {
  counter += 1;
  const txId = `20000000-0000-4000-8000-000000000${counter}`;
  return {
    payment: {
      id: `10000000-0000-4000-8000-000000000${counter}`,
      liabilityId: liabilityRef,
      transactionId: txId,
      createdAt: `${date}T01:00:00.000Z`,
      updatedAt: `${date}T01:00:00.000Z`,
      revision: 1,
    },
    transaction: {
      id: txId,
      kind: "repayment",
      liabilityId: liabilityRef,
      accountId,
      destinationId: null,
      categoryId: null,
      amount,
      fee: 0,
      date,
      title: "Pembayaran Belanja ponsel",
      notes: null,
      gold: null,
      createdAt: `${date}T01:00:00.000Z`,
      updatedAt: `${date}T01:00:00.000Z`,
      revision: 1,
    },
  };
}

function summaryFor(
  liability: Liability,
  schedule: InstallmentRow[],
  payments: Array<ReturnType<typeof pay>> = [],
) {
  return summarizeLiability(
    liability,
    schedule,
    payments.map((item) => item.payment),
    payments.map((item) => item.transaction),
  );
}

it("classifies AC08 boundaries for a 15 January 2027 due date", () => {
  const items = allocatePayments(
    makeLiability(),
    [row(1, "2027-01-15")],
    [],
    [],
  ).perInstallment;
  const item = items[0];
  if (!item) throw new Error("installment missing");
  const table: Array<[string, string]> = [
    ["2027-01-11", "scheduled"],
    ["2027-01-12", "soon"],
    ["2027-01-13", "soon"],
    ["2027-01-14", "soon"],
    ["2027-01-15", "today"],
    ["2027-01-16", "overdue"],
  ];
  for (const [today, expected] of table) {
    expect(installmentUrgency(item, today), today).toBe(expected);
  }
});

it("computes calendar differences across leap February and year boundaries", () => {
  expect(calendarDayDifference("2028-02-28", "2028-03-01")).toBe(2);
  expect(calendarDayDifference("2027-02-28", "2027-03-01")).toBe(1);
  expect(calendarDayDifference("2026-12-31", "2027-01-01")).toBe(1);
  expect(calendarDayDifference("2027-01-31", "2027-01-01")).toBe(-30);
  expect(calendarDayDifference("2027-01-15", "2027-01-15")).toBe(0);
});

it("keeps a settled installment warning-free and a partial one overdue with its remainder", () => {
  const liability = makeLiability();
  const partial = summaryFor(
    liability,
    [row(1, "2027-01-15", 400_000)],
    [pay(100_000, "2027-01-20")],
  );
  const partialItem = partial.result.perInstallment[0];
  if (!partialItem) throw new Error("installment missing");
  expect(partialItem.status).toBe("partial");
  expect(installmentUrgency(partialItem, "2027-01-20")).toBe("overdue");
  expect(installmentUrgency(partialItem, "2027-01-20")).toBe("overdue");
  const bill = contractBill(partial, "2027-01-20");
  expect(bill.installmentRemaining).toBe(300_000);

  const settled = summaryFor(
    liability,
    [row(1, "2027-01-15", 400_000)],
    [pay(400_000, "2027-01-20")],
  );
  const settledItem = settled.result.perInstallment[0];
  if (!settledItem) throw new Error("installment missing");
  expect(installmentUrgency(settledItem, "2027-01-20")).toBe("settled");
  expect(contractBill(settled, "2027-01-20").urgency).toBe("settled");
});

it("treats undated installments as no-due and never overdue", () => {
  const summary = summaryFor(
    makeLiability({ firstDueDate: null, term: 1, totalDue: 400_000 }),
    [row(1, null)],
  );
  const bill = contractBill(summary, "2030-01-01");
  expect(bill.urgency).toBe("none");
  expect(bill.dueDate).toBeNull();
  expect(bill.installmentRemaining).toBe(400_000);
});

it("prioritizes overdue contracts and keeps the oldest overdue installment relevant", () => {
  const today = "2027-02-01";
  const overdueOld = summaryFor(
    makeLiability({
      id: "33333333-3333-4333-8333-333333333333",
      title: "Lama",
    }),
    [row(1, "2027-01-05"), row(2, "2027-02-05"), row(3, "2027-03-05")].map(
      (item) => ({
        ...item,
        liabilityId: "33333333-3333-4333-8333-333333333333",
      }),
    ),
  );
  const scheduled = summaryFor(makeLiability({ title: "Baru" }), [
    row(1, "2027-03-10"),
    row(2, "2027-04-10"),
    row(3, "2027-05-10"),
  ]);
  const noDue = summaryFor(
    makeLiability({
      id: "44444444-4444-4444-8444-444444444444",
      title: "Tanpa tempo",
      term: 1,
      totalDue: 400_000,
      firstDueDate: null,
    }),
    [row(1, null)].map((item) => ({
      ...item,
      liabilityId: "44444444-4444-4444-8444-444444444444",
    })),
  );
  const bills = [scheduled, noDue, overdueOld].map((s) =>
    contractBill(s, today),
  );
  expect(sortActiveBills(bills).map((b) => b.summary.liability.title)).toEqual([
    "Lama",
    "Baru",
    "Tanpa tempo",
  ]);
  const next = summarizeNextBill([scheduled, noDue, overdueOld], today);
  expect(next.kind).toBe("dated");
  if (next.kind === "dated") {
    expect(next.bill.summary.liability.title).toBe("Lama");
    expect(next.bill.dueDate).toBe("2027-01-05");
    expect(next.bill.installmentRemaining).toBe(400_000);
  }
});

it("falls back to the no-due total and then to no active bill", () => {
  const today = "2027-02-01";
  const noDueA = summaryFor(
    makeLiability({
      id: "44444444-4444-4444-8444-444444444444",
      term: 1,
      totalDue: 1_000_000,
      firstDueDate: null,
    }),
    [row(1, null, 1_000_000)].map((item) => ({
      ...item,
      liabilityId: "44444444-4444-4444-8444-444444444444",
    })),
  );
  const noDueB = summaryFor(
    makeLiability({
      id: "55555555-5555-4555-8555-555555555555",
      term: 1,
      totalDue: 250_000,
      firstDueDate: null,
    }),
    [row(1, null, 250_000)].map((item) => ({
      ...item,
      liabilityId: "55555555-5555-4555-8555-555555555555",
    })),
  );
  expect(summarizeNextBill([noDueA, noDueB], today)).toEqual({
    kind: "noDue",
    total: 1_250_000,
    count: 2,
  });

  const settled = summaryFor(
    makeLiability(),
    [row(1, "2027-01-15", 1_200_000)],
    [pay(1_200_000, "2027-01-20")],
  );
  expect(summarizeNextBill([settled], today)).toEqual({ kind: "none" });
  const parts = partitionBills([settled, noDueA], today);
  expect(parts.active.map((b) => b.summary.liability.id)).toEqual([
    "44444444-4444-4444-8444-444444444444",
  ]);
  expect(parts.settled.map((b) => b.summary.liability.id)).toEqual([
    liabilityId,
  ]);
});

it("keeps exact MAX_SAFE no-due totals and reports overflow instead of rounding", () => {
  const today = "2027-02-01";
  const noDueFor = (id: string, amount: number) =>
    summaryFor(
      makeLiability({ id, term: 1, totalDue: amount, firstDueDate: null }),
      [row(1, null, amount)].map((item) => ({ ...item, liabilityId: id })),
    );
  const max = Number.MAX_SAFE_INTEGER;
  const idA = "66666666-6666-4666-8666-666666666666";
  const idB = "77777777-7777-4777-8777-777777777777";

  // Aggregation landing exactly on the safe bound succeeds exactly.
  expect(
    summarizeNextBill([noDueFor(idA, max - 1), noDueFor(idB, 1)], today),
  ).toEqual({
    kind: "noDue",
    total: max,
    count: 2,
  });

  // One rupiah past the bound is unavailable, never rounded down or up.
  expect(
    summarizeNextBill([noDueFor(idA, max), noDueFor(idB, 2)], today),
  ).toEqual({ kind: "noDueUnavailable", count: 2 });
});

it("AC09: a December payment settles a January installment without double counting", () => {
  const liability = makeLiability({ recordedDate: "2026-12-20" });
  const schedule = [row(1, "2027-01-15", 400_000)];
  const payment = pay(400_000, "2026-12-28");
  const result = allocatePayments(
    liability,
    schedule,
    [payment.payment],
    [payment.transaction],
  );
  expect(result.perInstallment[0]?.status).toBe("settled");
  expect(result.perInstallment[0]?.remaining).toBe(0);
  expect(result.paidTotal).toBe(400_000);

  const december = periodCashFlow([payment.transaction], {
    start: "2026-12-01",
    end: "2026-12-31",
  });
  expect(december.financingOut).toBe(400_000);
  const january = periodCashFlow([payment.transaction], {
    start: "2027-01-01",
    end: "2027-01-31",
  });
  expect(january.financingOut).toBe(0);
});
