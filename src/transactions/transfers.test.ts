import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import { addAccount, archiveAccount, startProfile } from "../accounts/accounts";
import { createDatabase } from "../data/database";
import { createLocalRepository } from "../data/repository";
import { reportPeriod } from "../domain/calendar";
import { actualBalances, periodCashFlow } from "../domain/cash-flow";
import {
  cashImpact,
  commitCash,
  transactionInput,
  transferAmounts,
  type CashDraft,
} from "./cash-records";

const today = "2026-12-15";
const databases: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

async function setup() {
  const indexedDB = new IDBFactory();
  const connect = () => {
    const db = createDatabase("transfer-tests", { indexedDB, IDBKeyRange });
    databases.push(db);
    return createLocalRepository(db);
  };
  const repo = connect();
  const other = connect();
  await startProfile(
    repo,
    crypto.randomUUID(),
    {
      name: "Asal sintetis",
      openingBalance: "1000000",
      openingDate: "2026-12-01",
    },
    today,
  );
  await addAccount(
    repo,
    crypto.randomUUID(),
    {
      name: "Tujuan sintetis",
      openingBalance: "100000",
      openingDate: today,
    },
    today,
  );
  const accounts = await repo.list("accounts");
  const source = accounts.find(({ name }) => name === "Asal sintetis");
  const destination = accounts.find(({ name }) => name === "Tujuan sintetis");
  if (!source || !destination) throw new Error("Fixture needs two accounts");
  const draft: CashDraft = {
    kind: "transfer",
    accountId: source.id,
    destinationId: destination.id,
    categoryId: "",
    amount: "500000",
    fee: "2500",
    date: today,
    title: "Transfer sintetis",
    notes: "",
  };
  const id = crypto.randomUUID();
  return { repo, other, accounts, source, destination, draft, id };
}

it("AC03 commits one record, moves principal between accounts and expenses the fee once", async () => {
  const { repo, other, accounts, source, destination, draft, id } =
    await setup();
  const operation = crypto.randomUUID();
  const change = { kind: "create", id, draft } as const;

  await expect(commitCash(repo, operation, change, today)).resolves.toBe(
    "committed",
  );
  await expect(commitCash(other, operation, change, today)).resolves.toBe(
    "already-committed",
  );
  const rows = await repo.list("transactions");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    kind: "transfer",
    accountId: source.id,
    destinationId: destination.id,
    categoryId: null,
    fee: 2500,
  });
  const balances = actualBalances(accounts, rows, today);
  expect(balances.byAccount.get(source.id)).toBe(497500);
  expect(balances.byAccount.get(destination.id)).toBe(600000);
  expect(balances.total).toBe(1097500);
  expect(periodCashFlow(rows, reportPeriod("monthly", today))).toMatchObject({
    inflow: 0,
    expense: 2500,
    outflow: 2500,
    transferFees: 2500,
    net: -2500,
  });
});

it("rejects the same account, invalid fees and dates before either account opened", async () => {
  const { repo, source, draft, id } = await setup();
  for (const [override, field] of [
    [{ destinationId: source.id }, "destinationId"],
    [{ destinationId: "" }, "destinationId"],
    [{ fee: "-1" }, "fee"],
    [{ fee: "7,5" }, "fee"],
    [{ amount: String(Number.MAX_SAFE_INTEGER), fee: "1" }, "fee"],
    [{ date: "2026-12-14" }, "date"],
    [{ date: "2026-12-16" }, "date"],
  ] as const) {
    await expect(
      commitCash(
        repo,
        crypto.randomUUID(),
        { kind: "create", id, draft: { ...draft, ...override } },
        today,
      ),
    ).rejects.toMatchObject({ field });
  }
  expect(await repo.list("transactions")).toEqual([]);
  expect(transferAmounts("500.000", "")).toEqual({
    amount: 500000,
    fee: 0,
    debit: 500000,
  });
});

it("includes the old and new destination in confirmation, then reverses the remaining transfer on deletion", async () => {
  const { repo, draft, id, source, destination } = await setup();
  await addAccount(
    repo,
    crypto.randomUUID(),
    { name: "Tujuan baru", openingBalance: "0", openingDate: today },
    today,
  );
  const accounts = await repo.list("accounts");
  const target = accounts.find(({ name }) => name === "Tujuan baru");
  if (!target) throw new Error("Fixture needs a new destination");
  await commitCash(
    repo,
    crypto.randomUUID(),
    { kind: "create", id, draft },
    today,
  );
  const original = await repo.get("transactions", id);
  if (original?.kind !== "transfer")
    throw new Error("Fixture needs an initial transfer");

  const update = {
    ...draft,
    destinationId: target.id,
    amount: "400000",
    fee: "",
  };
  const approved = cashImpact(
    accounts,
    [original],
    today,
    original,
    transactionInput(id, update, accounts, [], today, original),
  );
  expect(approved).toEqual(
    expect.arrayContaining([
      { accountId: source.id, before: 497500, after: 600000 },
      { accountId: destination.id, before: 600000, after: 100000 },
      { accountId: target.id, before: 0, after: 400000 },
    ]),
  );
  await commitCash(
    repo,
    crypto.randomUUID(),
    {
      kind: "update",
      id,
      revision: original.revision,
      draft: update,
      approved,
    },
    today,
  );
  const edited = await repo.get("transactions", id);
  if (edited?.kind !== "transfer")
    throw new Error("Fixture needs the edited transfer");
  expect(edited).toMatchObject({
    revision: 2,
    fee: 0,
    destinationId: target.id,
  });
  await commitCash(
    repo,
    crypto.randomUUID(),
    {
      kind: "delete",
      id,
      revision: edited.revision,
      approved: cashImpact(accounts, [edited], today, edited),
    },
    today,
  );
  const remaining = await repo.list("transactions");
  expect(remaining).toEqual([]);
  expect(actualBalances(accounts, remaining, today).byAccount).toEqual(
    new Map([
      [source.id, 1000000],
      [destination.id, 100000],
      [target.id, 0],
    ]),
  );
});

it("rechecks the new destination after another tab archives it", async () => {
  const { repo, other, draft, id } = await setup();
  await addAccount(
    repo,
    crypto.randomUUID(),
    { name: "Dapat diarsipkan", openingBalance: "0", openingDate: today },
    today,
  );
  const accounts = await repo.list("accounts");
  const target = accounts.find(({ name }) => name === "Dapat diarsipkan");
  if (!target) throw new Error("Fixture needs a zero-balance account");
  await commitCash(
    repo,
    crypto.randomUUID(),
    { kind: "create", id, draft },
    today,
  );
  const original = await repo.get("transactions", id);
  if (original?.kind !== "transfer")
    throw new Error("Fixture needs an initial transfer");
  const update = { ...draft, destinationId: target.id };
  const approved = cashImpact(
    accounts,
    [original],
    today,
    original,
    transactionInput(id, update, accounts, [], today, original),
  );
  await archiveAccount(
    other,
    crypto.randomUUID(),
    target,
    new Date(`${today}T09:00:00Z`),
  );
  await expect(
    commitCash(
      repo,
      crypto.randomUUID(),
      {
        kind: "update",
        id,
        revision: original.revision,
        draft: update,
        approved,
      },
      today,
    ),
  ).rejects.toMatchObject({ field: "destinationId" });
  expect(await repo.get("transactions", id)).toEqual(original);
});
