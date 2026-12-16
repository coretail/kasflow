import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import { createDatabase } from "../data/database";
import {
  createLocalRepository,
  type LocalRepository,
} from "../data/repository";
import { periodCashFlow } from "../domain/cash-flow";
import { historyEntries } from "../history/history";
import { addAccount, readProfile, startProfile } from "../accounts/accounts";
import { createLiability, liabilityImpacts } from "./liabilities";
import {
  allocatePayments,
  type Liability,
  type LiabilityDraft,
  type RepaymentTransaction,
} from "./liabilities";
import {
  createPayment,
  deletePayment,
  previewPayment,
  updatePayment,
  type PaymentDraft,
} from "./payments";

const today = "2026-12-15";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function setup() {
  const indexedDB = new IDBFactory();
  function connect() {
    const db = createDatabase("test-payments", { indexedDB, IDBKeyRange });
    databases.push(db);
    return db;
  }
  const db = connect();
  return {
    db,
    connect,
    first: createLocalRepository(db),
    second: createLocalRepository(connect()),
  };
}

async function createProfile(
  repo: LocalRepository,
  openingBalance = "2.000.000",
) {
  await startProfile(
    repo,
    crypto.randomUUID(),
    { name: "BCA", openingDate: "2026-12-01", openingBalance },
    today,
  );
  const [account] = await repo.list("accounts");
  if (!account) throw new Error("Test requires an account");
  return account;
}

function paylaterDraft(): LiabilityDraft {
  return {
    kind: "paylater",
    origin: "new",
    party: "SPayLater",
    title: "Belanja ponsel",
    recordedDate: "2026-12-05",
    totalDue: "1.200.000",
    received: "",
    accountId: "",
    term: "3",
    firstDueDate: "2027-01-10",
    noDueDate: false,
  };
}

async function createContract(repo: LocalRepository): Promise<Liability> {
  await createLiability(repo, crypto.randomUUID(), paylaterDraft(), today);
  const profile = await readProfile(repo, today);
  const contract = profile.liabilities[0];
  if (!contract) throw new Error("Contract missing in test");
  return contract;
}

function paymentDraft(
  accountId: string,
  amount: string,
  overrides: Partial<PaymentDraft> = {},
): PaymentDraft {
  return { amount, accountId, date: "2026-12-15", notes: "", ...overrides };
}

async function approvedImpacts(
  repo: LocalRepository,
  contract: Liability,
  installments: Awaited<ReturnType<typeof repo.list<"installments">>>,
  draft: PaymentDraft,
  before?: RepaymentTransaction,
) {
  const profile = await readProfile(repo, today);
  return previewPayment(
    profile.accounts,
    profile.transactions,
    contract,
    installments,
    profile.payments,
    today,
    draft,
    before ? { before, excludeTransactionId: before.id } : undefined,
  ).impacts;
}

async function resultFor(repo: LocalRepository, contract: Liability) {
  const profile = await readProfile(repo, today);
  return {
    profile,
    result: allocatePayments(
      contract,
      profile.installments,
      profile.payments,
      profile.transactions,
    ),
  };
}

it("AC05 and AC06: partial payments, cross-installment allocation, delete, settlement", async () => {
  const { first } = setup();
  const account = await createProfile(first);
  const contract = await createContract(first);

  let profile = await readProfile(first, today);
  expect(profile.balances.total).toBe(2_000_000);
  expect(profile.installments.map((row) => row.amount)).toEqual([
    400_000, 400_000, 400_000,
  ]);

  // AC05: pay the first installment.
  const firstDraft = paymentDraft(account.id, "400.000");
  await createPayment(
    first,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    firstDraft,
    undefined,
    undefined,
    today,
  );
  profile = await readProfile(first, today);
  expect(profile.balances.total).toBe(1_600_000);
  expect(profile.payments).toHaveLength(1);
  expect(
    profile.transactions.filter((row) => row.kind === "repayment"),
  ).toHaveLength(1);
  const december = periodCashFlow(profile.transactions, {
    start: "2026-12-01",
    end: "2026-12-31",
  });
  expect(december.financingOut).toBe(400_000);
  let { result } = await resultFor(first, contract);
  expect(result.remaining).toBe(800_000);
  expect(result.settledCount).toBe(1);
  expect(result.status).toBe("partial");

  const entries = historyEntries(profile.transactions, profile.liabilities);
  const repaymentEntry = entries.find((entry) => entry.kind === "repayment");
  expect(repaymentEntry?.amount).toBe(-400_000);
  expect(repaymentEntry?.party).toBe("SPayLater");

  // AC06: pay across the second and third installments.
  const secondDraft = paymentDraft(account.id, "500.000");
  await createPayment(
    first,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    secondDraft,
    undefined,
    undefined,
    today,
  );
  profile = await readProfile(first, today);
  expect(profile.balances.total).toBe(1_100_000);
  ({ result } = await resultFor(first, contract));
  expect(result.settledCount).toBe(2);
  expect(result.perInstallment[2]).toMatchObject({
    paid: 100_000,
    remaining: 300_000,
  });
  expect(result.remaining).toBe(300_000);

  // Delete the 500000 payment: money and progress are restored.
  const secondPayment = profile.payments.find(
    (row) => row.id !== result.payments[0]?.payment.id,
  );
  const secondTx = profile.transactions.find(
    (row) => row.id === secondPayment?.transactionId,
  ) as unknown as RepaymentTransaction;
  if (!secondPayment || !secondTx) throw new Error("Payment missing in test");
  const deleteApproved = liabilityImpacts(
    profile.accounts,
    profile.transactions,
    today,
    secondTx,
    undefined,
  );
  await deletePayment(
    first,
    crypto.randomUUID(),
    secondPayment.id,
    secondTx.revision,
    deleteApproved,
    today,
  );
  profile = await readProfile(first, today);
  expect(profile.balances.total).toBe(1_600_000);
  ({ result } = await resultFor(first, contract));
  expect(result.remaining).toBe(800_000);
  expect(result.settledCount).toBe(1);
  expect(profile.payments).toHaveLength(1);

  // Settle the rest atomically with the expected-remaining guard.
  const settleDraft = paymentDraft(account.id, "800.000");
  const approved = await approvedImpacts(
    first,
    contract,
    profile.installments,
    settleDraft,
  );
  const settleOperation = crypto.randomUUID();
  await createPayment(
    first,
    settleOperation,
    contract.id,
    contract.revision,
    settleDraft,
    800_000,
    approved,
    today,
  );
  await expect(
    createPayment(
      first,
      settleOperation,
      contract.id,
      contract.revision,
      settleDraft,
      800_000,
      approved,
      today,
    ),
  ).resolves.toBe("already-committed");
  profile = await readProfile(first, today);
  ({ result } = await resultFor(first, contract));
  expect(result.remaining).toBe(0);
  expect(result.status).toBe("settled");
  expect(result.settledCount).toBe(3);
  expect(profile.payments).toHaveLength(2);
  expect(
    profile.transactions.filter((row) => row.kind === "repayment"),
  ).toHaveLength(2);
  expect(profile.balances.total).toBe(800_000);

  // Settled contracts accept no further payment.
  await expect(
    createPayment(
      first,
      crypto.randomUUID(),
      contract.id,
      contract.revision,
      paymentDraft(account.id, "1.000"),
      undefined,
      undefined,
      today,
    ),
  ).rejects.toMatchObject({ field: "amount" });
});

it("AC10: two tabs settling the same remainder produce one effective payment", async () => {
  const { first, second } = setup();
  const account = await createProfile(first);
  const contract = await createContract(first);
  const seenBySecond = (await readProfile(second, today)).liabilities[0];
  if (!seenBySecond) throw new Error("Contract missing in test");

  const settle = paymentDraft(account.id, "1.200.000");
  await createPayment(
    first,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    settle,
    1_200_000,
    undefined,
    today,
  );

  await expect(
    createPayment(
      second,
      crypto.randomUUID(),
      seenBySecond.id,
      seenBySecond.revision,
      settle,
      1_200_000,
      undefined,
      today,
    ),
  ).rejects.toMatchObject({ field: "amount" });

  const profile = await readProfile(second, today);
  expect(profile.payments).toHaveLength(1);
  expect(
    profile.transactions.filter((row) => row.kind === "repayment"),
  ).toHaveLength(1);
  expect(
    allocatePayments(
      contract,
      profile.installments,
      profile.payments,
      profile.transactions,
    ).remaining,
  ).toBe(0);
});

it("edits amount and account, reorders allocation by date, and unlocks after deletion", async () => {
  const { first } = setup();
  const account = await createProfile(first);
  await addAccount(
    first,
    crypto.randomUUID(),
    { name: "Tunai", openingDate: "2026-12-01", openingBalance: "0" },
    today,
  );
  const contract = await createContract(first);
  let profile = await readProfile(first, today);
  const cash = profile.accounts.find((row) => row.id !== account.id);
  if (!cash) throw new Error("Second account missing in test");

  const draftA = paymentDraft(account.id, "400.000", { date: "2026-12-14" });
  const draftB = paymentDraft(account.id, "400.000", { date: "2026-12-15" });
  await createPayment(
    first,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    draftA,
    undefined,
    undefined,
    today,
  );
  await createPayment(
    first,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    draftB,
    undefined,
    undefined,
    today,
  );
  profile = await readProfile(first, today);
  let result = allocatePayments(
    contract,
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  const [paymentA, paymentB] = result.payments;
  if (!paymentA || !paymentB) throw new Error("Payments missing in test");

  // Move payment B to an earlier date than A: allocation order follows.
  const movedB = paymentDraft(account.id, "400.000", { date: "2026-12-13" });
  const txB = paymentB.transaction;
  await updatePayment(
    first,
    crypto.randomUUID(),
    paymentB.payment.id,
    txB.revision,
    movedB,
    await approvedImpacts(first, contract, profile.installments, movedB, txB),
    today,
  );
  profile = await readProfile(first, today);
  result = allocatePayments(
    contract,
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  expect(result.payments[0]?.payment.id).toBe(paymentB.payment.id);
  expect(result.payments[0]?.allocations[0]?.installment.sequence).toBe(1);

  // Change payment A amount and account: balances move between accounts.
  const editedA = paymentDraft(cash.id, "300.000", { date: "2026-12-14" });
  const txA = result.payments.find(
    (row) => row.payment.id === paymentA.payment.id,
  )?.transaction;
  if (!txA) throw new Error("Payment A tx missing in test");
  const beforeBalances = (await readProfile(first, today)).balances.byAccount;
  await updatePayment(
    first,
    crypto.randomUUID(),
    paymentA.payment.id,
    txA.revision,
    editedA,
    await approvedImpacts(first, contract, profile.installments, editedA, txA),
    today,
  );
  profile = await readProfile(first, today);
  result = allocatePayments(
    contract,
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  expect(result.paidTotal).toBe(700_000);
  expect(result.remaining).toBe(500_000);
  expect(result.settledCount).toBe(1);
  expect(profile.balances.byAccount.get(account.id)).toBe(
    (beforeBalances.get(account.id) ?? 0) + 400_000,
  );
  expect(profile.balances.byAccount.get(cash.id)).toBe(-300_000);

  // Delete both payments: the contract becomes editable again.
  for (const detail of [...result.payments]) {
    await deletePayment(
      first,
      crypto.randomUUID(),
      detail.payment.id,
      detail.transaction.revision,
      liabilityImpacts(
        profile.accounts,
        profile.transactions,
        today,
        detail.transaction,
        undefined,
      ),
      today,
    );
    profile = await readProfile(first, today);
  }
  expect(profile.payments).toHaveLength(0);
  expect(profile.balances.total).toBe(2_000_000);
});

it("rolls back both rows when the commit fails and rejects overpayment at the boundary", async () => {
  const { db, first } = setup();
  const account = await createProfile(first);
  const contract = await createContract(first);

  await expect(
    createPayment(
      first,
      crypto.randomUUID(),
      contract.id,
      contract.revision,
      paymentDraft(account.id, "1.200.001"),
      undefined,
      undefined,
      today,
    ),
  ).rejects.toMatchObject({ field: "amount" });
  expect(await first.list("payments")).toEqual([]);
  expect(await first.list("transactions")).toEqual([]);

  let failed = false;
  db.table("operations").hook("creating", () => {
    if (!failed) {
      failed = true;
      throw new DOMException("Kuota sintetis", "QuotaExceededError");
    }
  });
  await expect(
    createPayment(
      first,
      crypto.randomUUID(),
      contract.id,
      contract.revision,
      paymentDraft(account.id, "400.000"),
      undefined,
      undefined,
      today,
    ),
  ).rejects.toMatchObject({ code: "quota" });
  expect(await first.list("payments")).toEqual([]);
  expect(await first.list("transactions")).toEqual([]);
});

it("rejects a payment that would cross the safe integer bound", async () => {
  const { first } = setup();
  const account = await createProfile(first, `-${Number.MAX_SAFE_INTEGER}`);
  const contract = await createContract(first);
  await expect(
    createPayment(
      first,
      crypto.randomUUID(),
      contract.id,
      contract.revision,
      paymentDraft(account.id, "1"),
      undefined,
      undefined,
      today,
    ),
  ).rejects.toMatchObject({ field: "amount" });
  expect(await first.list("payments")).toEqual([]);
  expect(await first.list("transactions")).toEqual([]);
});

it("settlement requires the full remaining amount and rejects partial settlement", async () => {
  const { first } = setup();
  const account = await createProfile(first);
  const contract = await createContract(first);

  // Partial payments remain available through the non-settlement flow, but
  // a settlement naming the full remaining must not charge only part of it.
  await expect(
    createPayment(
      first,
      crypto.randomUUID(),
      contract.id,
      contract.revision,
      paymentDraft(account.id, "400.000"),
      1_200_000,
      undefined,
      today,
    ),
  ).rejects.toThrow("Pelunasan harus sama dengan seluruh sisa tagihan.");
  expect(await first.list("payments")).toEqual([]);
  expect(await first.list("transactions")).toEqual([]);
  let profile = await readProfile(first, today);
  expect(profile.balances.total).toBe(2_000_000);
  expect(
    allocatePayments(
      contract,
      profile.installments,
      profile.payments,
      profile.transactions,
    ).remaining,
  ).toBe(1_200_000);

  // The full remaining settlement commits and retires the contract.
  await createPayment(
    first,
    crypto.randomUUID(),
    contract.id,
    contract.revision,
    paymentDraft(account.id, "1.200.000"),
    1_200_000,
    undefined,
    today,
  );
  profile = await readProfile(first, today);
  const result = allocatePayments(
    contract,
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  expect(result.remaining).toBe(0);
  expect(result.status).toBe("settled");
  expect(profile.balances.total).toBe(800_000);
});

it("rejects a stale settlement confirmation after another tab changes the remaining", async () => {
  const { first, second } = setup();
  const account = await createProfile(first);
  const contract = await createContract(first);
  const seenBySecond = (await readProfile(second, today)).liabilities[0];
  if (!seenBySecond) throw new Error("Contract missing in test");

  // The other tab pays part of the bill first: remaining drops to Rp800.000.
  await createPayment(
    second,
    crypto.randomUUID(),
    seenBySecond.id,
    seenBySecond.revision,
    paymentDraft(account.id, "400.000"),
    undefined,
    undefined,
    today,
  );

  // This tab confirms against the remaining it saw before that payment.
  await expect(
    createPayment(
      first,
      crypto.randomUUID(),
      contract.id,
      contract.revision,
      paymentDraft(account.id, "1.200.000"),
      1_200_000,
      undefined,
      today,
    ),
  ).rejects.toThrow(
    "Sisa tagihan berubah sejak pratinjau. Tinjau kembali sebelum membayar.",
  );

  const profile = await readProfile(first, today);
  expect(profile.payments).toHaveLength(1);
  expect(profile.balances.total).toBe(1_600_000);
  expect(
    allocatePayments(
      contract,
      profile.installments,
      profile.payments,
      profile.transactions,
    ).remaining,
  ).toBe(800_000);
});
