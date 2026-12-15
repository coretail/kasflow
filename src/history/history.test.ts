// @vitest-environment node
import { expect, it } from "vitest";
import type { Entity } from "../data/schema";
import {
  emptyHistoryFilters,
  historyDateError,
  historyEntries,
  historyGroups,
  matchingHistory,
} from "./history";

const id = (n: number) =>
  `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const meta = {
  createdAt: "2026-11-03T02:00:00.000Z",
  updatedAt: "2026-11-09T00:00:00.000Z",
  revision: 1,
};
const cash = {
  ...meta,
  date: "2026-11-03",
  amount: 1500,
  accountId: id(1),
  gold: null,
  fee: 0 as const,
  notes: null,
};
const expense: Entity<"transactions"> = {
  ...cash,
  id: id(11),
  kind: "expense",
  title: "Kopi pagi",
  notes: "Rapat KANTOR",
  categoryId: id(3),
  liabilityId: null,
  destinationId: null,
};
const transfer: Entity<"transactions"> = {
  ...cash,
  id: id(12),
  kind: "transfer",
  title: "Pindah",
  destinationId: id(2),
  fee: 500,
  categoryId: null,
  liabilityId: null,
};
const debt: Entity<"liabilities"> = {
  ...meta,
  id: id(30),
  kind: "debt",
  origin: "new",
  party: "Koperasi Bina",
  title: "Kursi",
  recordedDate: "2026-11-02",
  totalDue: 2000,
  term: 1,
  firstDueDate: "2026-11-04",
};
const paylater: Entity<"liabilities"> = {
  ...debt,
  id: id(31),
  kind: "paylater",
  title: "Belanja kredit",
  party: "Toko Uji",
};
const loan = {
  ...cash,
  id: id(13),
  kind: "loan_in",
  title: "Terima pinjaman",
  categoryId: null,
  liabilityId: debt.id,
  destinationId: null,
} satisfies Entity<"transactions">;
const repayment: Entity<"transactions"> = {
  ...loan,
  id: id(14),
  kind: "repayment",
  title: "Bayar pinjaman",
  date: "2026-11-04",
};

it("sorts by calendar date, creation time and ID instead of update time", () => {
  const later = {
    ...expense,
    id: id(10),
    createdAt: "2026-11-03T02:00:00.250Z",
  };
  const rows = historyEntries([expense, repayment, later, transfer], []);
  expect(rows.map(({ id: key }) => key)).toEqual([
    repayment.id,
    later.id,
    transfer.id,
    expense.id,
  ]);
  expect([...historyGroups(rows).keys()]).toEqual(["2026-11-04", "2026-11-03"]);
});

it("matches title, notes and party case-insensitively", () => {
  const entries = historyEntries([expense, loan, repayment], [debt, paylater]);
  expect(
    matchingHistory(entries, {
      ...emptyHistoryFilters,
      query: "  kAnToR  ",
    }).map(({ id: key }) => key),
  ).toEqual([expense.id]);
  expect(
    matchingHistory(entries, { ...emptyHistoryFilters, query: "KOPI" }).map(
      ({ id: key }) => key,
    ),
  ).toEqual([expense.id]);
  expect(
    matchingHistory(entries, {
      ...emptyHistoryFilters,
      query: "koperasi bina",
    }).map(({ id: key }) => key),
  ).toEqual([repayment.id, loan.id]);
});

it("combines inclusive date, account, category, kind and search filters using AND", () => {
  const entries = historyEntries([expense, transfer, repayment], []);
  const filters = {
    ...emptyHistoryFilters,
    accountId: id(1),
    categoryId: id(3),
    kind: "expense" as const,
    query: "kopi",
    from: "2026-11-03",
    to: "2026-11-03",
  };
  expect(matchingHistory(entries, filters).map(({ id: key }) => key)).toEqual([
    expense.id,
  ]);
  expect(matchingHistory(entries, { ...filters, to: "2026-11-02" })).toEqual(
    [],
  );
  expect(historyDateError({ ...filters, to: "2026-11-02" })).toContain(
    "Tanggal mulai",
  );
  expect(historyDateError({ ...filters, from: "2026-11-31" })).toBe(
    "Masukkan tanggal yang valid.",
  );
  expect(
    matchingHistory(entries, {
      ...emptyHistoryFilters,
      from: "2026-11-04",
    }).map(({ id: key }) => key),
  ).toEqual([repayment.id]);
});

it("matches either side of a transfer once and retains its separately reported fee", () => {
  const entries = historyEntries([expense, transfer], []);
  for (const accountId of [id(1), id(2)]) {
    expect(
      matchingHistory(entries, {
        ...emptyHistoryFilters,
        kind: "transfer",
        accountId,
      }),
    ).toEqual([
      expect.objectContaining({
        id: transfer.id,
        amount: transfer.amount,
        fee: 500,
      }),
    ]);
  }
});

it("preserves noncash liabilities and does not duplicate a debt with a disbursement", () => {
  const oldDebt = {
    ...debt,
    id: id(32),
    origin: "existing" as const,
    title: "Saldo sebelum mulai",
  };
  const rows = historyEntries([loan, repayment], [debt, paylater, oldDebt]);
  expect(rows).toHaveLength(4);
  expect(
    rows.filter((row) => row.kind === "debt" && row.liability?.id === debt.id),
  ).toEqual([expect.objectContaining({ id: loan.id, cash: true })]);
  expect(
    matchingHistory(rows, { ...emptyHistoryFilters, kind: "paylater" }),
  ).toEqual([
    expect.objectContaining({
      id: `liability-${paylater.id}`,
      cash: false,
      accountId: null,
    }),
  ]);
  expect(rows.find((row) => row.liability?.id === oldDebt.id)).toMatchObject({
    cash: false,
    kind: "debt",
  });
  expect(rows.find((row) => row.id === repayment.id)).toMatchObject({
    amount: -1500,
  });
});
