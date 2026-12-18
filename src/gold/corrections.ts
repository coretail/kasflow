import type { LocalRepository } from "../data/repository";
import type { Entity } from "../data/schema";
import { StorageError } from "../data/storage-error";
import { reportPeriod } from "../domain/calendar";
import { actualBalances, periodCashFlow } from "../domain/cash-flow";
import {
  goldBalances,
  goldOpeningInput,
  goldTransactionInput,
  type GoldOpeningDraft,
  type GoldTransactionDraft,
} from "./ledger";

type Opening = Entity<"goldOpenings">;
type Account = Entity<"accounts">;
type Transaction = Entity<"transactions">;
type GoldTransaction = Extract<Transaction, { gold: { brand: string } }>;
type GoldChange =
  | {
      target: "opening";
      action: "update";
      id: string;
      revision: number;
      draft: GoldOpeningDraft;
    }
  | { target: "opening"; action: "delete"; id: string; revision: number }
  | {
      target: "transaction";
      action: "update";
      id: string;
      revision: number;
      draft: GoldTransactionDraft;
    }
  | { target: "transaction"; action: "delete"; id: string; revision: number };

export interface GoldSnapshot {
  openings: readonly Opening[];
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  startDate: string;
}

export function previewGoldCorrection(
  snapshot: GoldSnapshot,
  change: GoldChange,
  today: string,
) {
  const { openings, transactions, accounts, startDate } = snapshot;
  const oldOpening =
    change.target === "opening"
      ? openings.find((row) => row.id === change.id)
      : undefined;
  const stored =
    change.target === "transaction"
      ? transactions.find((row) => row.id === change.id)
      : undefined;
  const oldTransaction =
    stored && (stored.kind === "gold_buy" || stored.kind === "gold_sell")
      ? stored
      : undefined;
  const old = change.target === "opening" ? oldOpening : oldTransaction;
  if (!old || old.revision !== change.revision) throw new StorageError("stale");
  if (oldTransaction) {
    const oldAccount = accounts.find(
      (row) => row.id === oldTransaction.accountId,
    );
    if (!oldAccount || oldAccount.archivedAt !== null)
      throw new StorageError("account-archived");
  }

  let newOpening: Opening | undefined;
  let newTransaction: GoldTransaction | undefined;
  if (change.action === "update") {
    if (change.target === "opening" && oldOpening) {
      newOpening = {
        ...oldOpening,
        ...goldOpeningInput(oldOpening.id, change.draft),
      };
    } else if (change.target === "transaction" && oldTransaction) {
      const value = goldTransactionInput(
        accounts,
        startDate,
        today,
        change.draft,
        oldTransaction.id,
      );
      newTransaction = { ...oldTransaction, ...value };
    }
  }
  const nextOpenings = openings.filter((row) => row.id !== oldOpening?.id);
  if (newOpening) nextOpenings.push(newOpening);
  const nextRows = transactions.filter((row) => row.id !== oldTransaction?.id);
  if (newTransaction) nextRows.push(newTransaction);
  const beforeGold = goldBalances(openings, transactions);
  const afterGold = goldBalances(nextOpenings, nextRows);
  const beforeCash = actualBalances(accounts, transactions, today).byAccount;
  const afterCash = actualBalances(accounts, nextRows, today).byAccount;
  const brands = new Set(
    [
      oldOpening?.brand,
      newOpening?.brand,
      oldTransaction?.gold.brand,
      newTransaction?.gold.brand,
    ].filter((v): v is string => v !== undefined),
  );
  const accountIds = new Set(
    [oldTransaction?.accountId, newTransaction?.accountId].filter(
      (v): v is string => v !== undefined,
    ),
  );
  for (const id of accountIds) {
    const account = accounts.find((row) => row.id === id);
    if (!account || account.archivedAt !== null)
      throw new StorageError("account-archived");
  }
  for (const date of new Set(
    [today, oldTransaction?.date, newTransaction?.date].filter(
      (v): v is string => v !== undefined,
    ),
  )) {
    periodCashFlow(nextRows, reportPeriod("monthly", date));
  }
  const impact = {
    before: old,
    after: newOpening ?? newTransaction ?? null,
    brands: [...brands].sort().map((brand) => ({
      brand,
      before: beforeGold.byBrand.get(brand) ?? 0,
      after: afterGold.byBrand.get(brand) ?? 0,
    })),
    cash: [...accountIds].sort().map((id) => ({
      accountId: id,
      before: beforeCash.get(id) ?? 0,
      after: afterCash.get(id) ?? 0,
    })),
    totalWeight: { before: beforeGold.total, after: afterGold.total },
  };
  return { impact, newOpening, newTransaction };
}

export type GoldCorrectionImpact = ReturnType<
  typeof previewGoldCorrection
>["impact"];

export function commitGoldCorrection(
  repo: LocalRepository,
  operationId: string,
  change: GoldChange,
  approved: GoldCorrectionImpact,
  today: string,
) {
  return repo.commitWith(
    operationId,
    ["settings", "accounts", "goldOpenings", "transactions"],
    async (read) => {
      const [settings, accounts, openings, transactions] = await Promise.all([
        read.list("settings"),
        read.list("accounts"),
        read.list("goldOpenings"),
        read.list("transactions"),
      ]);
      if (!settings[0]) throw new StorageError("profile-required");
      const result = previewGoldCorrection(
        { accounts, openings, transactions, startDate: settings[0].startDate },
        change,
        today,
      );
      if (JSON.stringify(result.impact) !== JSON.stringify(approved))
        throw new StorageError("balance-changed");
      if (change.target === "opening") {
        if (change.action === "delete")
          return [
            {
              kind: "delete",
              store: "goldOpenings",
              id: change.id,
              expectedRevision: change.revision,
            },
          ];
        return [
          {
            kind: "update",
            store: "goldOpenings",
            value: result.newOpening!,
            expectedRevision: change.revision,
          },
        ];
      }
      if (change.action === "delete")
        return [
          {
            kind: "delete",
            store: "transactions",
            id: change.id,
            expectedRevision: change.revision,
          },
        ];
      return [
        {
          kind: "update",
          store: "transactions",
          value: result.newTransaction!,
          expectedRevision: change.revision,
        },
      ];
    },
  );
}
