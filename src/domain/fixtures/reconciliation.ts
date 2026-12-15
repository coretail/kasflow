import type { CashTransaction, OpeningBalance } from "../cash-flow";
import type { InstallmentBalance } from "../installments";

// Synthetic reconciliation example from spec.md §2 and DESIGN.md §3.
export const reconciliation = {
  today: "2026-12-15",
  accounts: [
    {
      id: "synthetic-bca",
      openingDate: "2026-12-01",
      openingBalance: 2_000_000,
    },
  ] satisfies OpeningBalance[],
  transactions: [
    {
      kind: "income",
      accountId: "synthetic-bca",
      date: "2026-12-01",
      amount: 5_000_000,
      fee: 0,
    },
    {
      kind: "expense",
      accountId: "synthetic-bca",
      date: "2026-12-02",
      amount: 500_000,
      fee: 0,
    },
    {
      kind: "repayment",
      accountId: "synthetic-bca",
      date: "2026-12-05",
      amount: 400_000,
      fee: 0,
    },
  ] satisfies CashTransaction[],
  payLaterTotal: 1_200_000,
  installments: [
    { dueDate: "2026-12-05", amount: 400_000, remaining: 0 },
    { dueDate: "2027-01-05", amount: 400_000, remaining: 400_000 },
    { dueDate: "2027-02-05", amount: 400_000, remaining: 400_000 },
  ] satisfies InstallmentBalance[],
  expected: {
    actualBalance: 6_100_000,
    outstanding: 800_000,
    balanceAfterLiabilities: 5_300_000,
    net: 4_100_000,
  },
};
