import { describe, expect, it } from "vitest";
import { assertCalendarDate } from "../domain/calendar";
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
    { date: "0000-01-01" },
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

describe("stored opening dates", () => {
  const account = {
    ...meta,
    name: "Rekening uji",
    openingBalance: 0,
    archivedAt: null,
  };

  it("rejects year zero in both storage and the domain calendar", () => {
    const openingDate = "0000-01-01";
    expect(
      entitySchemas.accounts.safeParse({ ...account, openingDate }).success,
    ).toBe(false);
    expect(() => assertCalendarDate(openingDate)).toThrow(RangeError);
  });

  it.each(["0001-01-01", "2028-02-29", "9999-12-31"])(
    "accepts %s in both storage and the domain calendar",
    (openingDate) => {
      const stored = entitySchemas.accounts.parse({ ...account, openingDate });
      expect(() => assertCalendarDate(stored.openingDate)).not.toThrow();
    },
  );
});

it("validates canonical gold rows and their exact transaction amount", () => {
  const gold = { brand: "ANTAM", weightUnits: 1, pricePerGram: 2_005_000 };
  const row = {
    ...expense,
    kind: "gold_buy",
    categoryId: null,
    gold,
    amount: 201,
  };
  expect(entitySchemas.transactions.safeParse(row).success).toBe(true);
  expect(
    entitySchemas.transactions.safeParse({ ...row, kind: "gold_sell" }).success,
  ).toBe(true);
  for (const changes of [
    { amount: 200 },
    { fee: 1 },
    { categoryId: expense.categoryId },
    { destinationId: expense.accountId },
    { liabilityId: expense.accountId },
    { gold: { ...gold, brand: "antam" } },
    { gold: { ...gold, weightUnits: 0 } },
    { gold: { ...gold, pricePerGram: 1 } },
    { gold: null },
    { kind: "expense", categoryId: expense.categoryId },
  ])
    expect(
      entitySchemas.transactions.safeParse({ ...row, ...changes }).success,
    ).toBe(false);
  const opening = {
    ...meta,
    brand: "Galeri 24",
    weightUnits: 1,
    openingCost: null,
  };
  expect(entitySchemas.goldOpenings.safeParse(opening).success).toBe(true);
  for (const changes of [
    { brand: "galeri24" },
    { brand: "" },
    { weightUnits: 0 },
    { openingCost: 0 },
    { openingCost: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    expect(
      entitySchemas.goldOpenings.safeParse({ ...opening, ...changes }).success,
    ).toBe(false);
  }
});
