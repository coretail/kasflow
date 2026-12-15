import { describe, expect, it } from "vitest";
import { entitySchemas } from "./schema";

const meta = {
  id: "a0000000-0000-4000-8000-000000000010",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  revision: 1,
};

const expense = {
  ...meta,
  accountId: "a0000000-0000-4000-8000-000000000001",
  categoryId: "a0000000-0000-4000-8000-000000000002",
  destinationId: null,
  liabilityId: null,
  gold: null,
  kind: "expense",
  title: "Belanja uji",
  notes: null,
  date: "2026-12-01",
  amount: 5000,
  fee: 0,
};

describe("transaction schema v1", () => {
  it("accepts an expense and a transfer to another account with an optional fee", () => {
    expect(entitySchemas.transactions.safeParse(expense).success).toBe(true);
    expect(
      entitySchemas.transactions.safeParse({
        ...expense,
        kind: "transfer",
        categoryId: null,
        destinationId: "a0000000-0000-4000-8000-000000000003",
        fee: 2500,
      }).success,
    ).toBe(true);
  });

  it.each([
    { amount: Number.MAX_SAFE_INTEGER + 1 },
    { amount: 0 },
    { amount: 1.5 },
    { date: "2026-02-30" },
    { fee: 1 },
    { categoryId: null },
    { notes: undefined },
    { kind: "repayment", categoryId: null },
    { kind: "transfer", categoryId: null, destinationId: expense.accountId },
  ])("rejects invalid transaction fields %j", (changes) => {
    expect(
      entitySchemas.transactions.safeParse({ ...expense, ...changes }).success,
    ).toBe(false);
  });
});
