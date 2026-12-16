import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import { createDatabase } from "../data/database";
import {
  createLocalRepository,
  type LocalRepository,
} from "../data/repository";
import { reportPeriod } from "../domain/calendar";
import { periodCashFlow } from "../domain/cash-flow";
import { historyEntries } from "../history/history";
import { readProfile, startProfile } from "../accounts/accounts";
import { commitCash } from "../transactions/cash-records";
import {
  activeObligations,
  createLiability,
  summarizeLiability,
  type LiabilityDraft,
} from "./liabilities";
import { createPayment } from "./payments";

const today = "2026-12-15";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function setup() {
  const indexedDB = new IDBFactory();
  const db = createDatabase("test-phase3a-gate", {
    indexedDB,
    IDBKeyRange,
  });
  databases.push(db);
  return createLocalRepository(db);
}

async function cash(
  repo: LocalRepository,
  kind: "income" | "expense",
  amount: string,
  title: string,
  categoryName: string,
  accountId: string,
) {
  const profile = await readProfile(repo, today);
  const category = profile.categories.find(
    (row) => row.name === categoryName && row.kind === kind,
  );
  if (!category) throw new Error(`Category ${categoryName} missing in test`);
  await commitCash(
    repo,
    crypto.randomUUID(),
    {
      kind: "create",
      id: crypto.randomUUID(),
      draft: {
        kind,
        amount,
        title,
        accountId,
        categoryId: category.id,
        date: today,
        notes: "",
      },
    },
    today,
  );
}

it("spec reconciliation: opening balance, salary, cash expense, PayLater, first payment", async () => {
  const repo = setup();
  await startProfile(
    repo,
    crypto.randomUUID(),
    { name: "Tunai", openingDate: "2026-12-01", openingBalance: "2.000.000" },
    today,
  );
  let profile = await readProfile(repo, today);
  const account = profile.accounts[0];
  if (!account) throw new Error("Account missing in test");
  expect(profile.balances.total).toBe(2_000_000);

  await cash(repo, "income", "5.000.000", "Gaji Desember", "Gaji", account.id);
  await cash(
    repo,
    "expense",
    "500.000",
    "Belanja bulanan",
    "Belanja",
    account.id,
  );
  profile = await readProfile(repo, today);
  expect(profile.balances.total).toBe(6_500_000);

  const paylater: LiabilityDraft = {
    kind: "paylater",
    origin: "new",
    party: "SPayLater",
    title: "Belanja ponsel",
    recordedDate: "2026-12-10",
    totalDue: "1.200.000",
    received: "",
    accountId: "",
    term: "3",
    firstDueDate: "2027-01-10",
    noDueDate: false,
  };
  await createLiability(repo, crypto.randomUUID(), paylater, today);
  profile = await readProfile(repo, today);
  expect(profile.balances.total).toBe(6_500_000);
  expect(
    profile.transactions.filter((row) => row.kind === "loan_in"),
  ).toHaveLength(0);
  expect(
    profile.transactions.filter((row) => row.kind === "expense"),
  ).toHaveLength(1);
  expect(
    activeObligations(
      profile.liabilities,
      profile.installments,
      profile.payments,
      profile.transactions,
    ),
  ).toBe(1_200_000);
  expect(profile.installments.map((row) => row.amount)).toEqual([
    400_000, 400_000, 400_000,
  ]);

  const contract = profile.liabilities[0];
  if (!contract) throw new Error("Contract missing in test");
  await createPayment(
    repo,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    { amount: "400.000", accountId: account.id, date: today, notes: "" },
    undefined,
    undefined,
    today,
  );

  profile = await readProfile(repo, today);
  const summary = summarizeLiability(
    contract,
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  const obligations = activeObligations(
    profile.liabilities,
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  expect(profile.balances.total).toBe(6_100_000);
  expect(obligations).toBe(800_000);
  expect(profile.balances.total - obligations).toBe(5_300_000);
  expect(summary.result.settledCount).toBe(1);
  expect(summary.result.progressTotal).toBe(3);
  expect(profile.payments).toHaveLength(1);
  expect(
    profile.transactions.filter((row) => row.kind === "repayment"),
  ).toHaveLength(1);
  expect(profile.transactions.map((row) => row.kind).toSorted()).toEqual([
    "expense",
    "income",
    "repayment",
  ]);

  const december = periodCashFlow(
    profile.transactions,
    reportPeriod("monthly", today),
  );
  expect(december.income).toBe(5_000_000);
  expect(december.expense).toBe(500_000);
  expect(december.financingOut).toBe(400_000);
  expect(december.net).toBe(4_100_000);

  const entries = historyEntries(profile.transactions, profile.liabilities);
  expect(entries).toHaveLength(4);
  expect(entries.filter((entry) => entry.cash)).toHaveLength(3);
  expect(entries.filter((entry) => !entry.cash)).toHaveLength(1);
});
