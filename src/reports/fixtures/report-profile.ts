import type { Profile } from "../../accounts/accounts";
import type { Entity } from "../../data/schema";
import { actualBalances } from "../../domain/cash-flow";

export const reportFixtureToday = "2026-12-15";

export const reportIds = {
  account: "00000000-0000-4000-8000-000000000001",
  incomeCategory: "00000000-0000-4000-8000-000000000101",
  foodCategory: "00000000-0000-4000-8000-000000000102",
  adminCategory: "00000000-0000-4000-8000-000000000103",
  archivedCategory: "00000000-0000-4000-8000-000000000104",
  income: "00000000-0000-4000-8000-000000000201",
  expense: "00000000-0000-4000-8000-000000000202",
  repayment: "00000000-0000-4000-8000-000000000203",
  paylater: "00000000-0000-4000-8000-000000000301",
  installment1: "00000000-0000-4000-8000-000000000302",
  installment2: "00000000-0000-4000-8000-000000000303",
  installment3: "00000000-0000-4000-8000-000000000304",
  payment: "00000000-0000-4000-8000-000000000401",
} as const;

function metadata(id: string, date: string) {
  return {
    id,
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
    revision: 1,
  };
}

export function reportAccount(
  id: string,
  name: string,
  openingDate: string,
  openingBalance: number,
): Entity<"accounts"> {
  return {
    ...metadata(id, openingDate),
    name,
    openingDate,
    openingBalance,
    archivedAt: null,
  };
}

export function reportCategory(
  id: string,
  name: string,
  kind: "income" | "expense",
  options: { systemKey?: string | null; archivedDate?: string } = {},
): Entity<"categories"> {
  return {
    ...metadata(id, options.archivedDate ?? "2026-12-01"),
    name,
    kind,
    systemKey: options.systemKey ?? null,
    archivedAt: options.archivedDate
      ? `${options.archivedDate}T00:00:00.000Z`
      : null,
  };
}

export function reportIncome(
  id: string,
  accountId: string,
  categoryId: string,
  amount: number,
  date: string,
  title = "Pemasukan",
): Entity<"transactions"> {
  return {
    ...metadata(id, date),
    kind: "income",
    accountId,
    destinationId: null,
    categoryId,
    liabilityId: null,
    amount,
    fee: 0,
    date,
    title,
    notes: null,
    gold: null,
  };
}

export function reportExpense(
  id: string,
  accountId: string,
  categoryId: string,
  amount: number,
  date: string,
  title = "Pengeluaran",
): Entity<"transactions"> {
  return {
    ...metadata(id, date),
    kind: "expense",
    accountId,
    destinationId: null,
    categoryId,
    liabilityId: null,
    amount,
    fee: 0,
    date,
    title,
    notes: null,
    gold: null,
  };
}

export function reportTransfer(
  id: string,
  accountId: string,
  destinationId: string,
  amount: number,
  fee: number,
  date: string,
): Entity<"transactions"> {
  return {
    ...metadata(id, date),
    kind: "transfer",
    accountId,
    destinationId,
    categoryId: null,
    liabilityId: null,
    amount,
    fee,
    date,
    title: "Transfer",
    notes: null,
    gold: null,
  };
}

export function reportLoanIn(
  id: string,
  accountId: string,
  liabilityId: string,
  amount: number,
  date: string,
): Entity<"transactions"> {
  return {
    ...metadata(id, date),
    kind: "loan_in",
    accountId,
    destinationId: null,
    categoryId: null,
    liabilityId,
    amount,
    fee: 0,
    date,
    title: "Utang diterima",
    notes: null,
    gold: null,
  };
}

export function reportRepayment(
  id: string,
  accountId: string,
  liabilityId: string,
  amount: number,
  date: string,
): Entity<"transactions"> {
  return {
    ...metadata(id, date),
    kind: "repayment",
    accountId,
    destinationId: null,
    categoryId: null,
    liabilityId,
    amount,
    fee: 0,
    date,
    title: "Pembayaran tagihan",
    notes: null,
    gold: null,
  };
}

export function reportGold(
  id: string,
  kind: "gold_buy" | "gold_sell",
  accountId: string,
  amount: number,
  date: string,
  gold: { brand: string; weightUnits: number; pricePerGram: number },
): Entity<"transactions"> {
  return {
    ...metadata(id, date),
    kind,
    accountId,
    destinationId: null,
    categoryId: null,
    liabilityId: null,
    amount,
    fee: 0,
    date,
    title: kind === "gold_buy" ? "Beli emas" : "Jual emas",
    notes: null,
    gold,
  };
}

export function reportGoldOpening(
  id: string,
  brand: string,
  weightUnits: number,
  openingCost: number | null,
  date = "2026-12-01",
): Entity<"goldOpenings"> {
  return {
    ...metadata(id, date),
    brand,
    weightUnits,
    openingCost,
  };
}

export function reportGoldManualPrice(
  id: string,
  brand: string,
  publishedDate: string,
  buybackPerGram: number,
): Entity<"goldManualPrices"> {
  return {
    ...metadata(id, publishedDate),
    brand,
    publishedDate,
    buybackPerGram,
  };
}

export function reportLiability(
  id: string,
  values: {
    kind: "debt" | "paylater";
    origin: "new" | "existing";
    party: string;
    title: string;
    recordedDate: string;
    totalDue: number;
    term: number;
    firstDueDate: string | null;
  },
): Entity<"liabilities"> {
  return {
    ...metadata(id, values.recordedDate),
    ...values,
  };
}

export function reportInstallment(
  id: string,
  liabilityId: string,
  sequence: number,
  dueDate: string | null,
  amount: number,
): Entity<"installments"> {
  return {
    ...metadata(id, dueDate ?? "2026-12-01"),
    liabilityId,
    sequence,
    dueDate,
    amount,
  };
}

export function reportPayment(
  id: string,
  liabilityId: string,
  transactionId: string,
  date: string,
): Entity<"payments"> {
  return {
    ...metadata(id, date),
    liabilityId,
    transactionId,
  };
}

export interface ReportProfileParts {
  accounts: Profile["accounts"];
  transactions: Profile["transactions"];
  categories: Profile["categories"];
  liabilities: Profile["liabilities"];
  installments: Profile["installments"];
  payments: Profile["payments"];
  goldOpenings: Profile["goldOpenings"];
  goldManualPrices: Profile["goldManualPrices"];
}

export function reportParts(): ReportProfileParts {
  return {
    accounts: [
      reportAccount(reportIds.account, "BCA", "2026-12-01", 2_000_000),
    ],
    transactions: [
      reportIncome(
        reportIds.income,
        reportIds.account,
        reportIds.incomeCategory,
        5_000_000,
        "2026-12-01",
        "Gaji",
      ),
      reportExpense(
        reportIds.expense,
        reportIds.account,
        reportIds.foodCategory,
        500_000,
        "2026-12-02",
        "Belanja",
      ),
      reportRepayment(
        reportIds.repayment,
        reportIds.account,
        reportIds.paylater,
        400_000,
        "2026-12-05",
      ),
    ],
    categories: [
      reportCategory(reportIds.incomeCategory, "Gaji", "income"),
      reportCategory(reportIds.foodCategory, "Makanan & minuman", "expense"),
      reportCategory(reportIds.adminCategory, "Biaya admin", "expense", {
        systemKey: "admin_fee",
      }),
      reportCategory(reportIds.archivedCategory, "Transportasi", "expense", {
        archivedDate: "2026-12-10",
      }),
    ],
    liabilities: [
      reportLiability(reportIds.paylater, {
        kind: "paylater",
        origin: "new",
        party: "SPayLater",
        title: "Belanja PayLater",
        recordedDate: "2026-12-01",
        totalDue: 1_200_000,
        term: 3,
        firstDueDate: "2026-12-05",
      }),
    ],
    installments: [
      reportInstallment(
        reportIds.installment1,
        reportIds.paylater,
        1,
        "2026-12-05",
        400_000,
      ),
      reportInstallment(
        reportIds.installment2,
        reportIds.paylater,
        2,
        "2027-01-05",
        400_000,
      ),
      reportInstallment(
        reportIds.installment3,
        reportIds.paylater,
        3,
        "2027-02-05",
        400_000,
      ),
    ],
    payments: [
      reportPayment(
        reportIds.payment,
        reportIds.paylater,
        reportIds.repayment,
        "2026-12-05",
      ),
    ],
    goldOpenings: [],
    goldManualPrices: [],
  };
}

export function reportProfile(
  overrides: Partial<ReportProfileParts> = {},
  today = reportFixtureToday,
): Profile {
  const parts = { ...reportParts(), ...overrides };
  let balances: Profile["balances"];
  try {
    balances = actualBalances(parts.accounts, parts.transactions, today);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    balances = { byAccount: new Map(), total: 0, negativeAccountIds: [] };
  }
  return {
    settings: {
      id: "00000000-0000-4000-8000-000000000000",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      revision: 1,
      scope: "local",
      startDate: "2026-12-01",
      currency: "IDR",
      timeZone: "Asia/Jakarta",
      schemaVersion: 1,
    },
    ...parts,
    balances,
  };
}
