import { expect, it } from "vitest";
import type { Entity } from "../data/schema";
import {
  activeObligations,
  allocateInstallments,
  parseLiabilityDraft,
  previewLiability,
  summarizeLiability,
  type LiabilityDraft,
} from "./liabilities";

type Account = Entity<"accounts">;

const today = "2028-01-31";

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "BCA",
    openingBalance: 0,
    openingDate: "2027-01-01",
    archivedAt: null,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    revision: 1,
    ...overrides,
  };
}

const active = account();

function draft(overrides: Partial<LiabilityDraft> = {}): LiabilityDraft {
  return {
    kind: "debt",
    origin: "new",
    party: "Bank Contoh",
    title: "Pinjaman modal",
    recordedDate: "2028-01-01",
    totalDue: "1.000.000",
    received: "900.000",
    accountId: active.id,
    term: "3",
    firstDueDate: "2028-02-01",
    noDueDate: false,
    ...overrides,
  };
}

function fieldOf(run: () => unknown) {
  try {
    run();
  } catch (error) {
    return (error as { field?: string }).field;
  }
  throw new Error("Expected the draft to be rejected");
}

it("splits AC07 through the draft parser keeping the original day anchor", () => {
  const parsed = parseLiabilityDraft(
    draft({
      totalDue: "100.000",
      received: "100.000",
      recordedDate: "2028-01-31",
      firstDueDate: "2028-01-31",
    }),
    [active],
    today,
  );
  expect(parsed.schedule).toEqual([
    { sequence: 1, amount: 33_333, dueDate: "2028-01-31" },
    { sequence: 2, amount: 33_333, dueDate: "2028-02-29" },
    { sequence: 3, amount: 33_334, dueDate: "2028-03-31" },
  ]);
});

it("rolls December into January and keeps 31 March after a short February", () => {
  const rollover = parseLiabilityDraft(
    draft({
      kind: "paylater",
      origin: "new",
      received: "",
      accountId: "",
      recordedDate: "2026-12-01",
      totalDue: "300.000",
      firstDueDate: "2026-12-31",
    }),
    [active],
    "2026-12-01",
  );
  expect(rollover.schedule.map((item) => item.dueDate)).toEqual([
    "2026-12-31",
    "2027-01-31",
    "2027-02-28",
  ]);

  const nonLeap = parseLiabilityDraft(
    draft({
      recordedDate: "2027-01-31",
      firstDueDate: "2027-01-31",
    }),
    [active],
    "2027-01-31",
  );
  expect(nonLeap.schedule.map((item) => item.dueDate)).toEqual([
    "2027-01-31",
    "2027-02-28",
    "2027-03-31",
  ]);
});

it("rejects invalid party, title, dates, amounts, and tenor on their fields", () => {
  const cases: Array<[Partial<LiabilityDraft>, string]> = [
    [{ party: "  " }, "party"],
    [{ title: "" }, "title"],
    [{ recordedDate: "2028-02-01" }, "recordedDate"],
    [{ recordedDate: "31/01/2028" }, "recordedDate"],
    [{ recordedDate: "2026-12-31" }, "recordedDate"],
    [{ totalDue: "0" }, "totalDue"],
    [{ totalDue: "10,5" }, "totalDue"],
    [{ received: "0" }, "received"],
    [{ received: "1.000.001" }, "received"],
    [{ accountId: "" }, "accountId"],
    [{ term: "0" }, "term"],
    [{ term: "-1" }, "term"],
    [{ term: "1,5" }, "term"],
    [{ term: "2.5" }, "term"],
    [{ term: "1000001" }, "term"],
    [{ firstDueDate: "" }, "firstDueDate"],
    [{ firstDueDate: "2027-12-31" }, "firstDueDate"],
  ];
  for (const [overrides, field] of cases) {
    expect(
      fieldOf(() => parseLiabilityDraft(draft(overrides), [active], today)),
      JSON.stringify(overrides),
    ).toBe(field);
  }
});

it("rejects disbursement into an archived account", () => {
  const archived = account({ archivedAt: "2027-06-01T00:00:00.000Z" });
  expect(fieldOf(() => parseLiabilityDraft(draft(), [archived], today))).toBe(
    "accountId",
  );
});

it("allows overdue existing debts but never a no-due PayLater", () => {
  const existing = parseLiabilityDraft(
    draft({
      origin: "existing",
      received: "",
      accountId: "",
      recordedDate: today,
      firstDueDate: "2027-06-15",
      term: "2",
    }),
    [active],
    today,
  );
  expect(existing.received).toBeNull();
  expect(existing.accountId).toBeNull();
  expect(existing.schedule[0]?.dueDate).toBe("2027-06-15");

  expect(
    fieldOf(() =>
      parseLiabilityDraft(
        draft({ kind: "paylater", noDueDate: true, firstDueDate: "" }),
        [active],
        today,
      ),
    ),
  ).toBe("firstDueDate");
});

it("accepts a single no-due debt only for term one", () => {
  const parsed = parseLiabilityDraft(
    draft({ term: "1", noDueDate: true, firstDueDate: "" }),
    [active],
    today,
  );
  expect(parsed.firstDueDate).toBeNull();
  expect(parsed.schedule).toEqual([
    { sequence: 1, amount: 1_000_000, dueDate: null },
  ]);

  expect(
    fieldOf(() =>
      parseLiabilityDraft(
        draft({ term: "2", noDueDate: true, firstDueDate: "" }),
        [active],
        today,
      ),
    ),
  ).toBe("noDueDate");
});

it("ignores received and account for PayLater regardless of origin", () => {
  const parsed = parseLiabilityDraft(
    draft({ kind: "paylater", origin: "existing" }),
    [active],
    today,
  );
  expect(parsed.received).toBeNull();
  expect(parsed.accountId).toBeNull();
});

it("previews no balance impact for PayLater and existing debts", () => {
  const paylater = previewLiability(
    [active],
    [],
    today,
    draft({ kind: "paylater", received: "", accountId: "" }),
  );
  expect(paylater.impacts).toEqual([]);
  expect(paylater.afterLoan).toBeUndefined();

  const existingDebt = previewLiability(
    [active],
    [],
    today,
    draft({ origin: "existing", received: "", accountId: "" }),
  );
  expect(existingDebt.impacts).toEqual([]);
});

it("previews the disbursement balance change for a new debt", () => {
  const preview = previewLiability([active], [], today, draft());
  expect(preview.impacts).toEqual([
    { accountId: active.id, before: 0, after: 900_000 },
  ]);
  expect(preview.afterLoan?.amount).toBe(900_000);
});

it("allocates partial payments from the oldest installment onward", () => {
  const rows = [1, 2, 3].map((sequence) => ({
    id: `00000000-0000-4000-8000-00000000000${sequence}`,
    liabilityId: "22222222-2222-4222-8222-222222222222",
    sequence,
    dueDate: `2028-0${sequence}-01`,
    amount: 100_000,
    createdAt: "2028-01-01T00:00:00.000Z",
    updatedAt: "2028-01-01T00:00:00.000Z",
    revision: 1,
  }));
  const allocations = allocateInstallments(rows, 150_000);
  expect(allocations.map(({ remaining }) => remaining)).toEqual([
    0, 50_000, 100_000,
  ]);
});

it("sums only the remaining obligation across contracts", () => {
  const liabilityId = "22222222-2222-4222-8222-222222222222";
  const liability: Entity<"liabilities"> = {
    id: liabilityId,
    kind: "paylater",
    origin: "new",
    party: "SPayLater",
    title: "Belanja",
    recordedDate: "2028-01-01",
    totalDue: 300_000,
    term: 3,
    firstDueDate: "2028-02-01",
    createdAt: "2028-01-01T00:00:00.000Z",
    updatedAt: "2028-01-01T00:00:00.000Z",
    revision: 1,
  };
  const installments = [1, 2, 3].map((sequence) => ({
    id: `00000000-0000-4000-8000-00000000000${sequence}`,
    liabilityId,
    sequence,
    dueDate: `2028-0${sequence + 1}-01`,
    amount: 100_000,
    createdAt: "2028-01-01T00:00:00.000Z",
    updatedAt: "2028-01-01T00:00:00.000Z",
    revision: 1,
  }));
  const summary = summarizeLiability(liability, installments, [], []);
  expect(summary.remaining).toBe(300_000);
  expect(activeObligations([liability], installments, [], [])).toBe(300_000);
});
