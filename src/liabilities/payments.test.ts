import { expect, it } from "vitest";
import type { Entity } from "../data/schema";
import {
  allocatePayments,
  type InstallmentRow,
  type Liability,
  type PaymentRow,
  type Transaction,
} from "./liabilities";
import {
  parsePaymentDraft,
  repaymentInput,
  type PaymentDraft,
} from "./payments";

const today = "2026-12-15";
const liabilityId = "22222222-2222-4222-8222-222222222222";
const accountId = "11111111-1111-4111-8111-111111111111";

const liability: Liability = {
  id: liabilityId,
  kind: "paylater",
  origin: "new",
  party: "SPayLater",
  title: "Belanja ponsel",
  recordedDate: "2026-12-05",
  totalDue: 1_200_000,
  term: 3,
  firstDueDate: "2027-01-10",
  createdAt: "2026-12-05T00:00:00.000Z",
  updatedAt: "2026-12-05T00:00:00.000Z",
  revision: 1,
};

function installment(
  sequence: number,
  dueDate: string | null = null,
): InstallmentRow {
  return {
    id: `00000000-0000-4000-8000-00000000000${sequence}`,
    liabilityId,
    sequence,
    dueDate: dueDate ?? `2027-0${sequence}-10`,
    amount: 400_000,
    createdAt: "2026-12-05T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
    revision: 1,
  };
}

const schedule = [installment(1), installment(2), installment(3)];

let counter = 0;
function payment(
  amount: number,
  date: string,
  createdAt: string,
): { payment: PaymentRow; transaction: Transaction } {
  counter += 1;
  const id = `10000000-0000-4000-8000-00000000000${counter}`;
  const txId = `20000000-0000-4000-8000-00000000000${counter}`;
  return {
    payment: {
      id,
      liabilityId,
      transactionId: txId,
      createdAt,
      updatedAt: createdAt,
      revision: 1,
    },
    transaction: {
      id: txId,
      kind: "repayment",
      liabilityId,
      accountId,
      destinationId: null,
      categoryId: null,
      amount,
      fee: 0,
      date,
      title: "Pembayaran Belanja ponsel",
      notes: null,
      gold: null,
      createdAt,
      updatedAt: createdAt,
      revision: 1,
    },
  };
}

function run(rows: Array<ReturnType<typeof payment>>) {
  return allocatePayments(
    liability,
    schedule,
    rows.map((row) => row.payment),
    rows.map((row) => row.transaction),
  );
}

it("starts unpaid with the oldest installment waiting", () => {
  const result = run([]);
  expect(result.status).toBe("unpaid");
  expect(result.remaining).toBe(1_200_000);
  expect(result.settledCount).toBe(0);
  expect(result.nextUnpaid?.sequence).toBe(1);
});

it("AC05 allocates the first payment to the first installment", () => {
  const first = payment(400_000, "2026-12-15", "2026-12-15T01:00:00.000Z");
  const result = run([first]);
  expect(result.paidTotal).toBe(400_000);
  expect(result.remaining).toBe(800_000);
  expect(result.status).toBe("partial");
  expect(result.settledCount).toBe(1);
  expect(result.perInstallment.map((item) => item.status)).toEqual([
    "settled",
    "unpaid",
    "unpaid",
  ]);
  expect(result.payments[0]?.allocations).toEqual([
    { installment: schedule[0], amount: 400_000 },
  ]);
  expect(result.nextUnpaid?.sequence).toBe(2);
});

it("AC06 spans installments and recomputes after deleting the middle payment", () => {
  const first = payment(400_000, "2026-12-15", "2026-12-15T01:00:00.000Z");
  const second = payment(500_000, "2026-12-16", "2026-12-16T01:00:00.000Z");
  const result = run([first, second]);
  expect(result.remaining).toBe(300_000);
  expect(result.settledCount).toBe(2);
  expect(result.perInstallment[2]).toMatchObject({
    paid: 100_000,
    remaining: 300_000,
    status: "partial",
  });
  expect(result.payments[1]?.allocations).toEqual([
    { installment: schedule[1], amount: 400_000 },
    { installment: schedule[2], amount: 100_000 },
  ]);

  const afterDelete = run([first]);
  expect(afterDelete.remaining).toBe(800_000);
  expect(afterDelete.settledCount).toBe(1);
  expect(afterDelete.perInstallment[2]?.paid).toBe(0);
});

it("orders payments by date before createdAt regardless of read order", () => {
  const laterDate = payment(400_000, "2026-12-15", "2026-12-14T01:00:00.000Z");
  const earlierDate = payment(
    400_000,
    "2026-12-10",
    "2026-12-15T09:00:00.000Z",
  );
  const result = run([laterDate, earlierDate]);
  expect(result.payments.map((detail) => detail.payment.id)).toEqual([
    earlierDate.payment.id,
    laterDate.payment.id,
  ]);
  expect(result.payments[0]?.allocations[0]?.installment.sequence).toBe(1);
  expect(result.payments[1]?.allocations[0]?.installment.sequence).toBe(2);
});

it("allocates against a no-due installment the same way", () => {
  const noDueSchedule = [installment(1, null)];
  const custom: Liability = {
    ...liability,
    totalDue: 400_000,
    term: 1,
    firstDueDate: null,
  };
  const row = payment(400_000, "2026-12-15", "2026-12-15T01:00:00.000Z");
  const result = allocatePayments(
    custom,
    noDueSchedule,
    [row.payment],
    [row.transaction],
  );
  expect(result.status).toBe("settled");
  expect(result.remaining).toBe(0);
});

const account: Entity<"accounts"> = {
  id: accountId,
  name: "BCA",
  openingBalance: 0,
  openingDate: "2026-12-01",
  archivedAt: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  revision: 1,
};

function draft(overrides: Partial<PaymentDraft> = {}): PaymentDraft {
  return {
    amount: "400.000",
    accountId,
    date: "2026-12-15",
    notes: "",
    ...overrides,
  };
}

function fieldOf(runDraft: () => unknown) {
  try {
    runDraft();
  } catch (error) {
    return (error as { field?: string }).field;
  }
  throw new Error("Expected the payment draft to be rejected");
}

it("validates amount, account, and dates against the latest remaining", () => {
  const cases: Array<[Partial<PaymentDraft>, string, number]> = [
    [{ amount: "0" }, "amount", 800_000],
    [{ amount: "10,5" }, "amount", 800_000],
    [{ amount: "800.001" }, "amount", 800_000],
    [{ amount: "1000" }, "amount", 0],
    [{ accountId: "" }, "accountId", 800_000],
    [{ date: "2026-12-16" }, "date", 800_000],
    [{ date: "2026-12-04" }, "date", 800_000],
    [{ date: "2026-11-30" }, "date", 800_000],
    [{ date: "bukan-tanggal" }, "date", 800_000],
  ];
  for (const [overrides, field, remaining] of cases) {
    expect(
      fieldOf(() =>
        parsePaymentDraft(
          draft(overrides),
          [account],
          liability,
          remaining,
          today,
        ),
      ),
      JSON.stringify(overrides),
    ).toBe(field);
  }
  const archived = { ...account, archivedAt: "2026-12-10T00:00:00.000Z" };
  expect(
    fieldOf(() =>
      parsePaymentDraft(draft(), [archived], liability, 800_000, today),
    ),
  ).toBe("accountId");
});

it("builds a repayment input linked to the contract without duplication", () => {
  const parsed = parsePaymentDraft(
    draft({ notes: "  via aplikasi  " }),
    [account],
    liability,
    800_000,
    today,
  );
  expect(parsed.notes).toBe("via aplikasi");
  const input = repaymentInput(
    "30000000-0000-4000-8000-000000000001",
    liability,
    parsed,
  );
  expect(input).toMatchObject({
    kind: "repayment",
    liabilityId,
    accountId,
    amount: 400_000,
    fee: 0,
    categoryId: null,
    destinationId: null,
    gold: null,
  });
});
