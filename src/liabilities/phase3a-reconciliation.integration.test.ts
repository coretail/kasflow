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
  liabilityImpacts,
  summarizeLiability,
  type LiabilityDraft,
} from "./liabilities";
import {
  createPayment,
  deletePayment,
  previewPayment,
  updatePayment,
} from "./payments";

const today = "2026-12-15";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function setup() {
  const indexedDB = new IDBFactory();
  const open = () => {
    const db = createDatabase("test-phase3a-gate", {
      indexedDB,
      IDBKeyRange,
    });
    databases.push(db);
    return createLocalRepository(db);
  };
  return { repo: open(), open };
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

it("spec reconciliation: opening balance, salary, cash expense, PayLater, payment corrections, settlement cancellation and reopen", async () => {
  const fixture = setup();
  let repo = fixture.repo;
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
  const scheduleIds = profile.installments
    .toSorted((a, b) => a.sequence - b.sequence)
    .map((row) => row.id);
  expect(scheduleIds).toHaveLength(3);

  async function assertStage(expected: {
    balance: number;
    remaining: number;
    mutations: number;
    payments: number;
    settledCount: number;
    status: "unpaid" | "partial" | "settled";
    paidPerInstallment: number[];
    financingOut: number;
  }) {
    if (!contract) throw new Error("Contract missing in test");
    profile = await readProfile(repo, today);
    const obligations = activeObligations(
      profile.liabilities,
      profile.installments,
      profile.payments,
      profile.transactions,
    );
    const summary = summarizeLiability(
      contract,
      profile.installments,
      profile.payments,
      profile.transactions,
    );
    const { result } = summary;

    expect(profile.balances.total).toBe(expected.balance);
    expect(obligations).toBe(expected.remaining);
    expect(summary.remaining).toBe(expected.remaining);
    expect(result.remaining).toBe(expected.remaining);
    expect(result.status).toBe(expected.status);
    // Net position after obligations stays at the fixture invariant.
    expect(profile.balances.total - obligations).toBe(5_300_000);
    expect(profile.transactions).toHaveLength(expected.mutations);
    expect(profile.payments).toHaveLength(expected.payments);
    expect(result.settledCount).toBe(expected.settledCount);
    expect(result.progressTotal).toBe(3);
    expect(result.totalDue).toBe(1_200_000);
    expect(result.paidTotal + result.remaining).toBe(1_200_000);

    // The schedule itself never changes identity across payment corrections.
    expect(result.installments.map((row) => row.id)).toEqual(scheduleIds);
    expect(
      result.perInstallment.map((item) => [
        item.row.sequence,
        item.row.amount,
        item.row.dueDate,
      ]),
    ).toEqual([
      [1, 400_000, "2027-01-10"],
      [2, 400_000, "2027-02-10"],
      [3, 400_000, "2027-03-10"],
    ]);
    expect(result.perInstallment.map((item) => item.paid)).toEqual(
      expected.paidPerInstallment,
    );
    expect(result.perInstallment.map((item) => item.remaining)).toEqual(
      expected.paidPerInstallment.map((paid) => 400_000 - paid),
    );
    expect(result.perInstallment.map((item) => item.status)).toEqual(
      expected.paidPerInstallment.map((paid) =>
        paid === 0 ? "unpaid" : paid === 400_000 ? "settled" : "partial",
      ),
    );

    // Every payment links to exactly one valid repayment, with no orphan
    // or duplicate repayment transactions.
    const repayments = profile.transactions.filter(
      (row) => row.kind === "repayment",
    );
    expect(repayments).toHaveLength(expected.payments);
    expect(new Set(profile.payments.map((row) => row.transactionId)).size).toBe(
      profile.payments.length,
    );
    for (const payment of profile.payments) {
      expect(payment.liabilityId).toBe(contract.id);
      const transaction = profile.transactions.find(
        (row) => row.id === payment.transactionId,
      );
      expect(transaction?.kind).toBe("repayment");
      if (transaction?.kind === "repayment") {
        expect(transaction.liabilityId).toBe(contract.id);
        expect(transaction.amount).toBeGreaterThan(0);
      }
    }
    for (const transaction of repayments) {
      expect(
        profile.payments.filter((row) => row.transactionId === transaction.id),
      ).toHaveLength(1);
    }
    expect(result.payments).toHaveLength(expected.payments);
    for (const detail of result.payments) {
      expect(
        detail.allocations.reduce((sum, item) => sum + item.amount, 0),
      ).toBe(detail.amount);
      expect(detail.allocations.every((item) => item.amount > 0)).toBe(true);
    }

    const december = periodCashFlow(
      profile.transactions,
      reportPeriod("monthly", today),
    );
    expect(december.income).toBe(5_000_000);
    expect(december.expense).toBe(500_000);
    expect(december.financingIn).toBe(0);
    expect(december.financingOut).toBe(expected.financingOut);
    expect(december.net).toBe(4_500_000 - expected.financingOut);

    const entries = historyEntries(profile.transactions, profile.liabilities);
    expect(entries).toHaveLength(expected.mutations + 1);
    expect(entries.filter((entry) => entry.cash)).toHaveLength(
      expected.mutations,
    );
    expect(entries.filter((entry) => !entry.cash)).toHaveLength(1);
    expect(entries.filter((entry) => entry.kind === "repayment")).toHaveLength(
      expected.payments,
    );
    // Repayment history amounts are signed cash outflows: the sign itself
    // is asserted, never normalized away.
    for (const entry of entries.filter((entry) => entry.kind === "repayment")) {
      expect(entry.amount).toBeLessThan(0);
    }
    expect(
      entries
        .filter((entry) => entry.kind === "repayment")
        .map((entry) => entry.amount)
        .toSorted((a, b) => a - b),
    ).toEqual(
      result.payments.map((detail) => -detail.amount).toSorted((a, b) => a - b),
    );

    return { profile, summary, result };
  }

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

  let stage = await assertStage({
    balance: 6_100_000,
    remaining: 800_000,
    mutations: 3,
    payments: 1,
    settledCount: 1,
    status: "partial",
    paidPerInstallment: [400_000, 0, 0],
    financingOut: 400_000,
  });
  expect(profile.transactions.map((row) => row.kind).toSorted()).toEqual([
    "expense",
    "income",
    "repayment",
  ]);

  // Correct the payment down to Rp350.000 on the same account and date.
  const firstPayment = stage.result.payments[0];
  if (!firstPayment) throw new Error("First payment missing in test");
  const editedDraft = {
    amount: "350.000",
    accountId: account.id,
    date: today,
    notes: "",
  };
  const editApproved = previewPayment(
    profile.accounts,
    profile.transactions,
    contract,
    profile.installments,
    profile.payments,
    today,
    editedDraft,
    {
      before: firstPayment.transaction,
      excludeTransactionId: firstPayment.transaction.id,
    },
  ).impacts;
  await updatePayment(
    repo,
    crypto.randomUUID(),
    firstPayment.payment.id,
    firstPayment.transaction.revision,
    editedDraft,
    editApproved,
    today,
  );

  stage = await assertStage({
    balance: 6_150_000,
    remaining: 850_000,
    mutations: 3,
    payments: 1,
    settledCount: 0,
    status: "partial",
    paidPerInstallment: [350_000, 0, 0],
    financingOut: 350_000,
  });
  // The correction keeps the same payment and repayment identities.
  expect(stage.result.payments[0]?.payment.id).toBe(firstPayment.payment.id);
  expect(stage.result.payments[0]?.transaction.id).toBe(
    firstPayment.transaction.id,
  );

  // Delete the corrected payment: money and the whole obligation return.
  const corrected = stage.result.payments[0];
  if (!corrected) throw new Error("Corrected payment missing in test");
  await deletePayment(
    repo,
    crypto.randomUUID(),
    corrected.payment.id,
    corrected.transaction.revision,
    liabilityImpacts(
      profile.accounts,
      profile.transactions,
      today,
      corrected.transaction,
      undefined,
    ),
    today,
  );

  await assertStage({
    balance: 6_500_000,
    remaining: 1_200_000,
    mutations: 2,
    payments: 0,
    settledCount: 0,
    status: "unpaid",
    paidPerInstallment: [0, 0, 0],
    financingOut: 0,
  });
  expect(profile.transactions.map((row) => row.kind).toSorted()).toEqual([
    "expense",
    "income",
  ]);

  // Pay Rp500.000, spanning the first installment into the second.
  await createPayment(
    repo,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    { amount: "500.000", accountId: account.id, date: today, notes: "" },
    undefined,
    undefined,
    today,
  );

  stage = await assertStage({
    balance: 6_000_000,
    remaining: 700_000,
    mutations: 3,
    payments: 1,
    settledCount: 1,
    status: "partial",
    paidPerInstallment: [400_000, 100_000, 0],
    financingOut: 500_000,
  });
  expect(
    stage.result.payments[0]?.allocations.map((item) => [
      item.installment.sequence,
      item.amount,
    ]),
  ).toEqual([
    [1, 400_000],
    [2, 100_000],
  ]);

  // Settle the remaining Rp700.000 in full.
  const settleDraft = {
    amount: "700.000",
    accountId: account.id,
    date: today,
    notes: "",
  };
  const settleApproved = previewPayment(
    profile.accounts,
    profile.transactions,
    contract,
    profile.installments,
    profile.payments,
    today,
    settleDraft,
  ).impacts;
  await createPayment(
    repo,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    settleDraft,
    700_000,
    settleApproved,
    today,
  );

  stage = await assertStage({
    balance: 5_300_000,
    remaining: 0,
    mutations: 4,
    payments: 2,
    settledCount: 3,
    status: "settled",
    paidPerInstallment: [400_000, 400_000, 400_000],
    financingOut: 1_200_000,
  });
  const settlement = stage.result.payments.find(
    (detail) => detail.amount === 700_000,
  );
  if (!settlement) throw new Error("Settlement payment missing in test");
  expect(
    settlement.allocations.map((item) => [
      item.installment.sequence,
      item.amount,
    ]),
  ).toEqual([
    [2, 300_000],
    [3, 400_000],
  ]);
  expect(stage.result.nextUnpaid).toBeUndefined();

  // Cancel the settlement by deleting only that payment.
  await deletePayment(
    repo,
    crypto.randomUUID(),
    settlement.payment.id,
    settlement.transaction.revision,
    liabilityImpacts(
      profile.accounts,
      profile.transactions,
      today,
      settlement.transaction,
      undefined,
    ),
    today,
  );

  stage = await assertStage({
    balance: 6_000_000,
    remaining: 700_000,
    mutations: 3,
    payments: 1,
    settledCount: 1,
    status: "partial",
    paidPerInstallment: [400_000, 100_000, 0],
    financingOut: 500_000,
  });

  // Reopen the database: every figure and identity survives unchanged.
  const beforeReload = {
    paymentIds: stage.result.payments.map((detail) => detail.payment.id),
    transactionIds: stage.result.payments.map(
      (detail) => detail.transaction.id,
    ),
  };
  for (const db of databases.splice(0)) db.close();
  repo = fixture.open();

  stage = await assertStage({
    balance: 6_000_000,
    remaining: 700_000,
    mutations: 3,
    payments: 1,
    settledCount: 1,
    status: "partial",
    paidPerInstallment: [400_000, 100_000, 0],
    financingOut: 500_000,
  });
  expect(stage.result.payments.map((detail) => detail.payment.id)).toEqual(
    beforeReload.paymentIds,
  );
  expect(stage.result.payments.map((detail) => detail.transaction.id)).toEqual(
    beforeReload.transactionIds,
  );
  expect(stage.profile.liabilities.map((row) => row.id)).toEqual([contract.id]);
});
