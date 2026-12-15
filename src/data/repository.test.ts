import "fake-indexeddb/auto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase, schemaV1 } from "./database";
import fixture from "./fixtures/backup-v1.json";
import { createLocalRepository, type Change } from "./repository";
import { entitySchemas } from "./schema";

const fixtureAccount = entitySchemas.accounts.parse(fixture.data.accounts[0]);
const fixtureSettings = entitySchemas.settings.parse(fixture.data.settings[0]);
const account = {
  id: fixtureAccount.id,
  name: fixtureAccount.name,
  openingBalance: fixtureAccount.openingBalance,
  openingDate: fixtureAccount.openingDate,
  archivedAt: null,
};
const settings = {
  id: fixtureSettings.id,
  scope: fixtureSettings.scope,
  startDate: fixtureSettings.startDate,
  currency: fixtureSettings.currency,
  timeZone: fixtureSettings.timeZone,
  schemaVersion: fixtureSettings.schemaVersion,
};
const addAccount: Change = {
  kind: "create",
  store: "accounts",
  value: account,
};
const addSettings: Change = {
  kind: "create",
  store: "settings",
  value: settings,
};
const operation = (n: number) =>
  `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let connections: ReturnType<typeof createDatabase>[] = [];

afterEach(() => {
  for (const db of connections) db.close();
  connections = [];
});

function setup() {
  const indexedDB = new IDBFactory();
  function connect() {
    const db = createDatabase("kasflow-fixture-v1", { indexedDB, IDBKeyRange });
    connections.push(db);
    return db;
  }
  const db = connect();
  return { db, connect, repo: createLocalRepository(db) };
}

describe("repository IndexedDB v1", () => {
  it("reopens a persisted account and retains creation metadata across edits", async () => {
    const { db, connect, repo } = setup();
    await repo.commit(operation(1), [addAccount]);
    const before = await repo.get("accounts", account.id);
    db.close();

    const reopened = createLocalRepository(connect());
    await reopened.open();
    expect(await reopened.get("accounts", account.id)).toEqual(before);
    await reopened.commit(operation(2), [
      {
        kind: "update",
        store: "accounts",
        value: { ...account, name: "Sunting sintetis" },
        expectedRevision: 1,
      },
    ]);
    expect(await reopened.get("accounts", account.id)).toMatchObject({
      createdAt: before?.createdAt,
      name: "Sunting sintetis",
      revision: 2,
    });
    await reopened.commit(operation(3), [
      {
        kind: "delete",
        store: "accounts",
        id: account.id,
        expectedRevision: 2,
      },
    ]);
    expect(await reopened.get("accounts", account.id)).toBeUndefined();
  });

  it("discards earlier writes on validation failure and allows the same operation to retry", async () => {
    const { db, repo } = setup();
    await expect(
      repo.commit(operation(1), [
        addSettings,
        {
          kind: "create",
          store: "accounts",
          value: { ...account, openingBalance: 0.25 },
        },
      ]),
    ).rejects.toMatchObject({ code: "invalid" });
    expect(await repo.list("settings")).toEqual([]);
    expect(await db.table("operations").count()).toBe(0);
    await expect(
      repo.commit(operation(1), [addSettings, addAccount]),
    ).resolves.toBe("committed");
  });

  it("serializes two attempts of the same operation across connections", async () => {
    const { connect, db, repo } = setup();
    const otherTab = createLocalRepository(connect());
    const results = await Promise.all([
      repo.commit(operation(1), [addAccount, addSettings]),
      otherTab.commit(operation(1), [addAccount, addSettings]),
    ]);
    expect(results.sort()).toEqual(["already-committed", "committed"]);
    expect(await db.table("operations").count()).toBe(1);
    expect(await otherTab.list("accounts")).toHaveLength(1);
  });

  it("rejects edits and deletes based on a stale form without committing other writes", async () => {
    const { connect, repo } = setup();
    await repo.commit(operation(1), [addAccount]);
    const otherTab = createLocalRepository(connect());
    const stale = await otherTab.get("accounts", account.id);
    expect(stale?.revision).toBe(1);
    await repo.commit(operation(2), [
      {
        kind: "update",
        store: "accounts",
        value: { ...account, name: "Diperbarui" },
        expectedRevision: 1,
      },
    ]);
    await expect(
      otherTab.commit(operation(3), [
        addSettings,
        {
          kind: "update",
          store: "accounts",
          value: { ...account, name: "Form lama" },
          expectedRevision: 1,
        },
      ]),
    ).rejects.toMatchObject({ code: "stale" });
    await expect(
      otherTab.commit(operation(4), [
        {
          kind: "delete",
          store: "accounts",
          id: account.id,
          expectedRevision: 1,
        },
      ]),
    ).rejects.toMatchObject({ code: "stale" });
    expect(await otherTab.list("settings")).toEqual([]);
    expect(await repo.get("accounts", account.id)).toMatchObject({
      name: "Diperbarui",
      revision: 2,
    });
  });

  it("enforces unique schedule, payment and settings indexes", async () => {
    const { repo } = setup();
    const due = {
      id: operation(101),
      liabilityId: operation(102),
      sequence: 1,
      dueDate: null,
      amount: 500,
    };
    const payment = {
      id: operation(103),
      liabilityId: due.liabilityId,
      transactionId: operation(104),
    };
    await repo.commit(operation(1), [
      addSettings,
      { kind: "create", store: "installments", value: due },
      { kind: "create", store: "payments", value: payment },
    ]);
    const duplicates: Change[] = [
      {
        kind: "create",
        store: "settings",
        value: { ...settings, id: operation(105) },
      },
      {
        kind: "create",
        store: "installments",
        value: { ...due, id: operation(106) },
      },
      {
        kind: "create",
        store: "payments",
        value: { ...payment, id: operation(107) },
      },
    ];
    for (const duplicate of duplicates) {
      await expect(
        repo.commit(operation(2), [duplicate]),
      ).rejects.toMatchObject({ code: "duplicate" });
    }
  });

  it("rolls back existing data, writes and receipt on simulated quota exhaustion", async () => {
    const { db, repo } = setup();
    await repo.commit(operation(1), [addAccount]);
    const before = await repo.list("accounts");
    db.table("operations").hook("creating", () => {
      throw new DOMException("Kuota sintetis", "QuotaExceededError");
    });

    await expect(
      repo.commit(operation(2), [
        {
          kind: "update",
          store: "accounts",
          value: { ...account, name: "Gagal disimpan" },
          expectedRevision: 1,
        },
        addSettings,
      ]),
    ).rejects.toMatchObject({ code: "quota" });
    expect(await repo.list("accounts")).toEqual(before);
    expect(await repo.list("settings")).toEqual([]);
    expect(await db.table("operations").get(operation(2))).toBeUndefined();
  });

  it("notifies readers when another connection writes", async () => {
    const { connect, repo } = setup();
    const onRows = vi.fn();
    const onError = vi.fn();
    const unsubscribe = repo.observe("accounts", onRows, onError);
    try {
      await vi.waitFor(() => expect(onRows).toHaveBeenCalledWith([]));
      await createLocalRepository(connect()).commit(operation(1), [addAccount]);
      await vi.waitFor(() =>
        expect(onRows).toHaveBeenLastCalledWith([
          expect.objectContaining({ id: account.id, revision: 1 }),
        ]),
      );
      expect(onError).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it("rolls back a failed upgrade and retains the synthetic version 1 data and schema", async () => {
    const { connect, db } = setup();
    await db.open();
    await db.transaction("rw", ["accounts", "settings"], async () => {
      await db.table("accounts").add(fixtureAccount);
      await db.table("settings").add(fixtureSettings);
    });
    db.close();

    const candidate = connect();
    candidate
      .version(2)
      .stores({ ...schemaV1, testMigration: "id" })
      .upgrade(async (tx) => {
        await tx.table("accounts").update(account.id, { openingBalance: 0 });
        await tx.table("testMigration").add({ id: operation(11) });
        throw new DOMException("Migrasi sintetis gagal", "UpgradeError");
      });
    await expect(createLocalRepository(candidate).open()).rejects.toMatchObject(
      { code: "upgrade" },
    );

    const reopened = connect();
    await reopened.open();
    expect(reopened.backendDB().version).toBe(10);
    expect(
      reopened.backendDB().objectStoreNames.contains("testMigration"),
    ).toBe(false);
    expect(await reopened.table("accounts").toArray()).toEqual([
      fixtureAccount,
    ]);
    expect(await reopened.table("settings").toArray()).toEqual([
      fixtureSettings,
    ]);
  });
});
