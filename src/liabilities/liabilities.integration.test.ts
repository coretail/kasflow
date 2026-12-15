import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import { createDatabase } from "../data/database";
import {
  createLocalRepository,
  type LocalRepository,
} from "../data/repository";
import { periodCashFlow } from "../domain/cash-flow";
import { summarizeBills } from "../domain/installments";
import { historyEntries, matchingHistory } from "../history/history";
import { addAccount, readProfile, startProfile } from "../accounts/accounts";
import {
  activeObligations,
  createLiability,
  deleteLiability,
  findLoanIn,
  liabilityImpacts,
  previewLiability,
  updateLiability,
  type LiabilityDraft,
} from "./liabilities";

const today = "2026-12-15";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function setup() {
  const indexedDB = new IDBFactory();
  function connect() {
    const db = createDatabase("test-liabilities", { indexedDB, IDBKeyRange });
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

async function createProfile(repo: LocalRepository, openingBalance = "0") {
  await startProfile(
    repo,
    crypto.randomUUID(),
    { name: "Tunai", openingDate: "2026-12-01", openingBalance },
    today,
  );
  const [account] = await repo.list("accounts");
  if (!account) throw new Error("Test requires an account");
  return account;
}

function newDebt(accountId: string): LiabilityDraft {
  return {
    kind: "debt",
    origin: "new",
    party: "Bank Contoh",
    title: "Pinjaman modal",
    recordedDate: "2026-12-05",
    totalDue: "1.000.000",
    received: "900.000",
    accountId,
    term: "3",
    firstDueDate: "2027-01-05",
    noDueDate: false,
  };
}

function existingDebt(): LiabilityDraft {
  return {
    kind: "debt",
    origin: "existing",
    party: "Koperasi",
    title: "Utang lama",
    recordedDate: "2026-12-10",
    totalDue: "200.000",
    received: "",
    accountId: "",
    term: "2",
    firstDueDate: "2026-11-01",
    noDueDate: false,
  };
}

function paylater(): LiabilityDraft {
  return {
    kind: "paylater",
    origin: "new",
    party: "SPayLater",
    title: "Belanja ponsel",
    recordedDate: "2026-12-12",
    totalDue: "1.200.000",
    received: "",
    accountId: "",
    term: "3",
    firstDueDate: "2027-01-10",
    noDueDate: false,
  };
}

async function snapshot(repo: LocalRepository) {
  const profile = await readProfile(repo, today);
  if (!profile.settings) throw new Error("Profile required in test");
  return profile;
}

async function approvedFor(
  repo: LocalRepository,
  liabilityId: string,
  draft: LiabilityDraft,
) {
  const profile = await snapshot(repo);
  const liability = profile.liabilities.find((row) => row.id === liabilityId);
  if (!liability) throw new Error("Liability missing in test");
  return previewLiability(
    profile.accounts,
    profile.transactions,
    today,
    draft,
    {
      liability,
      installments: profile.installments.filter(
        (row) => row.liabilityId === liabilityId,
      ),
      loanIn: findLoanIn(profile.transactions, liabilityId),
    },
  ).impacts;
}

it("AC04: new debt adds financing inflow only, existing debt adds obligation only", async () => {
  const { first } = setup();
  const account = await createProfile(first);

  await createLiability(first, crypto.randomUUID(), newDebt(account.id), today);
  await createLiability(first, crypto.randomUUID(), existingDebt(), today);

  const profile = await snapshot(first);
  expect(profile.balances.total).toBe(900_000);
  expect(profile.liabilities).toHaveLength(2);
  expect(profile.installments).toHaveLength(5);

  const loans = profile.transactions.filter((row) => row.kind === "loan_in");
  expect(loans).toHaveLength(1);
  expect(loans[0]?.amount).toBe(900_000);

  const december = periodCashFlow(profile.transactions, {
    start: "2026-12-01",
    end: "2026-12-31",
  });
  expect(december.income).toBe(0);
  expect(december.financingIn).toBe(900_000);

  expect(
    activeObligations(
      profile.liabilities,
      profile.installments,
      profile.payments,
      profile.transactions,
    ),
  ).toBe(1_200_000);

  const entries = historyEntries(profile.transactions, profile.liabilities);
  const debtEntries = entries.filter((entry) => entry.kind === "debt");
  expect(debtEntries).toHaveLength(2);
  const disbursed = debtEntries.find((entry) => entry.cash);
  const nonCash = debtEntries.find((entry) => !entry.cash);
  expect(disbursed?.amount).toBe(900_000);
  expect(nonCash?.amount).toBe(200_000);

  const matches = matchingHistory(entries, {
    query: "koperasi",
    kind: "",
    categoryId: "",
    accountId: "",
    from: "",
    to: "",
  });
  expect(matches.map((entry) => entry.title)).toEqual(["Utang lama"]);
});

it("records PayLater and no-due debt without any cash transaction", async () => {
  const { first } = setup();
  const account = await createProfile(first, "500.000");
  await createLiability(first, crypto.randomUUID(), paylater(), today);
  await createLiability(
    first,
    crypto.randomUUID(),
    {
      ...existingDebt(),
      title: "Utang tanpa tempo",
      totalDue: "50.000",
      term: "1",
      firstDueDate: "",
      noDueDate: true,
    },
    today,
  );

  const profile = await snapshot(first);
  expect(profile.balances.total).toBe(500_000);
  expect(profile.transactions).toHaveLength(0);
  expect(
    activeObligations(
      profile.liabilities,
      profile.installments,
      profile.payments,
      profile.transactions,
    ),
  ).toBe(1_250_000);

  const noDue = profile.installments.find((row) => row.dueDate === null);
  expect(noDue?.amount).toBe(50_000);
  const bills = summarizeBills(
    profile.installments.map((row) => ({
      dueDate: row.dueDate,
      amount: row.amount,
      remaining: row.amount,
    })),
    { start: "2026-12-01", end: "2026-12-31" },
  );
  expect(bills.scheduledInPeriod).toBe(0);
  expect(bills.outstanding).toBe(1_250_000);
  expect(account.id).toBeTruthy();
});

it("is idempotent for a repeated operation and survives reopening", async () => {
  const { connect, first } = setup();
  const account = await createProfile(first);
  const operationId = crypto.randomUUID();
  await createLiability(first, operationId, newDebt(account.id), today);
  await expect(
    createLiability(first, operationId, newDebt(account.id), today),
  ).resolves.toBe("already-committed");

  let profile = await snapshot(first);
  expect(profile.liabilities).toHaveLength(1);
  expect(profile.installments).toHaveLength(3);
  expect(profile.transactions).toHaveLength(1);

  const reopened = createLocalRepository(connect());
  profile = await snapshot(reopened);
  expect(profile.balances.total).toBe(900_000);
  expect(profile.liabilities).toHaveLength(1);
});

it("rolls back every write when the commit receipt fails", async () => {
  const { db, first } = setup();
  const account = await createProfile(first);
  let failed = false;
  db.table("operations").hook("creating", () => {
    if (!failed) {
      failed = true;
      throw new DOMException("Kuota sintetis", "QuotaExceededError");
    }
  });

  await expect(
    createLiability(first, crypto.randomUUID(), newDebt(account.id), today),
  ).rejects.toMatchObject({ code: "quota" });
  expect(await first.list("liabilities")).toEqual([]);
  expect(await first.list("installments")).toEqual([]);
  expect(await first.list("transactions")).toEqual([]);
});

it("rejects a disbursement that would cross the safe integer bound", async () => {
  const { first } = setup();
  const account = await createProfile(first, String(Number.MAX_SAFE_INTEGER));
  await expect(
    createLiability(first, crypto.randomUUID(), newDebt(account.id), today),
  ).rejects.toMatchObject({ field: "received" });
  expect(await first.list("liabilities")).toEqual([]);
  expect(await first.list("transactions")).toEqual([]);
});

it("edits nominal and schedule, moves the disbursement account, and reverses on delete", async () => {
  const { first } = setup();
  const account = await createProfile(first);
  await addAccount(
    first,
    crypto.randomUUID(),
    { name: "BCA", openingDate: "2026-12-01", openingBalance: "0" },
    today,
  );
  const accounts = await first.list("accounts");
  const secondAccount = accounts.find((row) => row.id !== account.id);
  if (!secondAccount) throw new Error("Second account missing in test");

  await createLiability(first, crypto.randomUUID(), newDebt(account.id), today);
  let profile = await snapshot(first);
  const liability = profile.liabilities[0];
  if (!liability) throw new Error("Liability missing in test");

  const edited: LiabilityDraft = {
    ...newDebt(secondAccount.id),
    totalDue: "1.200.000",
    received: "950.000",
    term: "2",
  };
  const approved = await approvedFor(first, liability.id, edited);
  await updateLiability(
    first,
    crypto.randomUUID(),
    liability.id,
    liability.revision,
    edited,
    approved,
    today,
  );

  profile = await snapshot(first);
  expect(profile.balances.byAccount.get(account.id)).toBe(0);
  expect(profile.balances.byAccount.get(secondAccount.id)).toBe(950_000);
  const own = profile.installments.filter(
    (row) => row.liabilityId === liability.id,
  );
  expect(own.map((row) => row.amount)).toEqual([600_000, 600_000]);
  expect(findLoanIn(profile.transactions, liability.id)?.amount).toBe(950_000);
  expect(profile.transactions).toHaveLength(1);

  const current = profile.liabilities[0];
  if (!current) throw new Error("Liability missing in test");
  const deleteLoan = findLoanIn(profile.transactions, liability.id);
  const deleteApproved = deleteLoan
    ? liabilityImpacts(
        profile.accounts,
        profile.transactions,
        today,
        deleteLoan,
        undefined,
      )
    : [];
  await deleteLiability(
    first,
    crypto.randomUUID(),
    liability.id,
    current.revision,
    deleteApproved,
    today,
  );
  profile = await snapshot(first);
  expect(profile.liabilities).toHaveLength(0);
  expect(profile.installments).toHaveLength(0);
  expect(profile.transactions).toHaveLength(0);
  expect(profile.balances.total).toBe(0);
});

it("removes the disbursement when kind changes to PayLater and recreates it back", async () => {
  const { first } = setup();
  const account = await createProfile(first);
  await createLiability(first, crypto.randomUUID(), newDebt(account.id), today);
  let profile = await snapshot(first);
  const liability = profile.liabilities[0];
  if (!liability) throw new Error("Liability missing in test");

  const asPaylater: LiabilityDraft = {
    ...newDebt(account.id),
    kind: "paylater",
    received: "",
    accountId: "",
  };
  await updateLiability(
    first,
    crypto.randomUUID(),
    liability.id,
    liability.revision,
    asPaylater,
    await approvedFor(first, liability.id, asPaylater),
    today,
  );
  profile = await snapshot(first);
  expect(profile.transactions).toHaveLength(0);
  expect(profile.balances.total).toBe(0);
  expect(profile.liabilities[0]?.kind).toBe("paylater");

  const current = profile.liabilities[0];
  if (!current) throw new Error("Liability missing in test");
  await updateLiability(
    first,
    crypto.randomUUID(),
    current.id,
    current.revision,
    newDebt(account.id),
    await approvedFor(first, current.id, newDebt(account.id)),
    today,
  );
  profile = await snapshot(first);
  expect(profile.transactions).toHaveLength(1);
  expect(profile.balances.total).toBe(900_000);
});

it("rejects a stale edit from another tab after the contract changed", async () => {
  const { first, second } = setup();
  const account = await createProfile(first);
  await createLiability(first, crypto.randomUUID(), newDebt(account.id), today);
  const seenByFirst = (await snapshot(first)).liabilities[0];
  const seenBySecond = (await snapshot(second)).liabilities[0];
  if (!seenByFirst || !seenBySecond) throw new Error("Liability missing");

  const renamed = { ...newDebt(account.id), title: "Diubah tab kedua" };
  await updateLiability(
    second,
    crypto.randomUUID(),
    seenBySecond.id,
    seenBySecond.revision,
    renamed,
    await approvedFor(second, seenBySecond.id, renamed),
    today,
  );

  await expect(
    updateLiability(
      first,
      crypto.randomUUID(),
      seenByFirst.id,
      seenByFirst.revision,
      newDebt(account.id),
      await approvedFor(first, seenByFirst.id, newDebt(account.id)),
      today,
    ),
  ).rejects.toMatchObject({ code: "stale" });
  expect((await snapshot(second)).liabilities[0]?.title).toBe(
    "Diubah tab kedua",
  );
});

it("locks structure and deletion once a payment exists but allows title fixes", async () => {
  const { first } = setup();
  const account = await createProfile(first);
  await createLiability(first, crypto.randomUUID(), paylater(), today);
  const profile = await snapshot(first);
  const liability = profile.liabilities[0];
  if (!liability) throw new Error("Liability missing in test");

  const repaymentId = crypto.randomUUID();
  await first.commit(crypto.randomUUID(), [
    {
      kind: "create",
      store: "transactions",
      value: {
        id: repaymentId,
        kind: "repayment",
        liabilityId: liability.id,
        accountId: account.id,
        destinationId: null,
        categoryId: null,
        amount: 100_000,
        fee: 0,
        date: "2026-12-14",
        title: "Bayar SPayLater",
        notes: null,
        gold: null,
      },
    },
    {
      kind: "create",
      store: "payments",
      value: {
        id: crypto.randomUUID(),
        liabilityId: liability.id,
        transactionId: repaymentId,
      },
    },
  ]);

  const structural = { ...paylater(), totalDue: "1.300.000" };
  await expect(
    updateLiability(
      first,
      crypto.randomUUID(),
      liability.id,
      liability.revision,
      structural,
      [],
      today,
    ),
  ).rejects.toMatchObject({ code: "liability-locked" });
  await expect(
    deleteLiability(
      first,
      crypto.randomUUID(),
      liability.id,
      liability.revision,
      [],
      today,
    ),
  ).rejects.toMatchObject({ code: "liability-locked" });

  const retitled = { ...paylater(), title: "Belanja ponsel (koreksi)" };
  await updateLiability(
    first,
    crypto.randomUUID(),
    liability.id,
    liability.revision,
    retitled,
    [],
    today,
  );
  const after = await snapshot(first);
  expect(after.liabilities[0]?.title).toBe("Belanja ponsel (koreksi)");
  expect(after.liabilities[0]?.totalDue).toBe(1_200_000);
  expect(
    activeObligations(
      after.liabilities,
      after.installments,
      after.payments,
      after.transactions,
    ),
  ).toBe(1_100_000);
});
