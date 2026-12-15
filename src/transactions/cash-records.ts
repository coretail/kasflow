import type { Change, LocalRepository } from "../data/repository";
import type { Entity } from "../data/schema";
import { StorageError } from "../data/storage-error";
import { reportPeriod } from "../domain/calendar";
import {
  actualBalances,
  periodCashFlow,
  validatePostingDate,
  type CashTransaction,
} from "../domain/cash-flow";
import { parseRupiah, positiveRupiah } from "../domain/money";

type Account = Entity<"accounts">;
type Category = Entity<"categories">;
type Transaction = Entity<"transactions">;
export type DailyTransaction = Extract<
  Transaction,
  { kind: "income" | "expense" }
>;
export type DailyKind = DailyTransaction["kind"];
type Input = Omit<DailyTransaction, "createdAt" | "updatedAt" | "revision">;

export interface CashDraft {
  kind: DailyKind;
  amount: string;
  title: string;
  accountId: string;
  categoryId: string;
  date: string;
  notes: string;
}

export class CashInputError extends StorageError {
  readonly field: keyof CashDraft;
  constructor(field: keyof CashDraft, message: string) {
    super("invalid");
    this.field = field;
    this.message = message;
  }
}

export function isDailyTransaction(row: Transaction): row is DailyTransaction {
  return row.kind === "income" || row.kind === "expense";
}

export function latestFirst(rows: readonly Transaction[]) {
  return rows.toSorted(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      b.createdAt.localeCompare(a.createdAt) ||
      b.id.localeCompare(a.id),
  );
}

export function latestActiveAccount(
  accounts: readonly Account[],
  rows: readonly Transaction[],
) {
  const active = accounts.filter(({ archivedAt }) => archivedAt === null);
  const activeIds = new Set(active.map(({ id }) => id));
  const last = rows
    .filter(({ accountId }) => activeIds.has(accountId))
    .toSorted(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id),
    )[0];
  return (
    last?.accountId ??
    active.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))[0]?.id ??
    ""
  );
}

export function transactionInput(
  id: string,
  draft: CashDraft,
  accounts: readonly Account[],
  categories: readonly Category[],
  today: string,
  previous?: DailyTransaction,
): Input {
  let amount: number;
  try {
    amount = positiveRupiah(parseRupiah(draft.amount));
  } catch {
    throw new CashInputError(
      "amount",
      "Isi nominal Rupiah lebih dari Rp0, tanpa pecahan dan dalam batas angka aman.",
    );
  }
  const title = draft.title.trim();
  if (!title) throw new CashInputError("title", "Isi judul transaksi.");
  const category = categories.find(({ id }) => id === draft.categoryId);
  if (
    !category ||
    category.kind !== draft.kind ||
    (category.archivedAt !== null && category.id !== previous?.categoryId)
  ) {
    throw new CashInputError(
      "categoryId",
      "Pilih kategori yang tersedia untuk jenis transaksi ini.",
    );
  }
  const account = accounts.find(({ id }) => id === draft.accountId);
  if (!account || account.archivedAt !== null)
    throw new CashInputError("accountId", "Pilih rekening aktif.");
  try {
    validatePostingDate(draft.date, today, [account]);
  } catch {
    throw new CashInputError(
      "date",
      "Pilih tanggal dari tanggal awal rekening sampai hari ini.",
    );
  }
  return {
    id,
    kind: draft.kind,
    amount,
    title,
    accountId: account.id,
    categoryId: category.id,
    date: draft.date,
    notes: draft.notes.trim() || null,
    fee: 0,
    gold: null,
    liabilityId: null,
    destinationId: null,
  };
}

export interface BalanceImpact {
  accountId: string;
  before: number;
  after: number;
}

export function cashImpact(
  accounts: readonly Account[],
  rows: readonly Transaction[],
  today: string,
  before?: DailyTransaction,
  after?: Input,
): BalanceImpact[] {
  if (
    before &&
    accounts.find(({ id }) => id === before.accountId)?.archivedAt !== null
  ) {
    throw new StorageError("account-archived");
  }
  const changedRows: CashTransaction[] = before
    ? rows.filter(({ id }) => id !== before.id)
    : [...rows];
  if (after) changedRows.push(after);
  try {
    const oldBalances = actualBalances(accounts, rows, today).byAccount;
    const newBalances = actualBalances(accounts, changedRows, today).byAccount;
    // The current report and any edited month must remain representable after the write.
    const dates = new Set(
      [today, before?.date, after?.date].filter((date) => date !== undefined),
    );
    for (const date of dates)
      periodCashFlow(changedRows, reportPeriod("monthly", date));
    const ids = new Set(
      [before?.accountId, after?.accountId].filter((id) => id !== undefined),
    );
    return [...ids].map((accountId) => ({
      accountId,
      before: oldBalances.get(accountId) ?? 0,
      after: newBalances.get(accountId) ?? 0,
    }));
  } catch (error) {
    if (error instanceof RangeError)
      throw new CashInputError(
        "amount",
        "Saldo atau laporan setelah perubahan melewati batas angka aman.",
      );
    throw error;
  }
}

type CashMutation =
  | { kind: "create"; id: string; draft: CashDraft }
  | {
      kind: "update";
      id: string;
      revision: number;
      draft: CashDraft;
      approved: readonly BalanceImpact[];
    }
  | {
      kind: "delete";
      id: string;
      revision: number;
      approved: readonly BalanceImpact[];
    };

function checkImpact(
  approved: readonly BalanceImpact[],
  latest: readonly BalanceImpact[],
) {
  const matches =
    approved.length === latest.length &&
    latest.every((row) =>
      approved.some(
        (item) =>
          item.accountId === row.accountId &&
          item.before === row.before &&
          item.after === row.after,
      ),
    );
  if (!matches) throw new StorageError("balance-changed");
}

export function commitCash(
  repo: LocalRepository,
  operationId: string,
  change: CashMutation,
  today: string,
) {
  return repo.commitWith(
    operationId,
    ["accounts", "categories", "transactions", "settings"],
    async (read) => {
      const [accounts, categories, rows, settings] = await Promise.all([
        read.list("accounts"),
        read.list("categories"),
        read.list("transactions"),
        read.list("settings"),
      ]);
      if (!settings.length) throw new StorageError("profile-required");
      const stored = rows.find(({ id }) => id === change.id);
      let current: DailyTransaction | undefined;
      if (change.kind !== "create") {
        if (
          !stored ||
          !isDailyTransaction(stored) ||
          stored.revision !== change.revision
        ) {
          throw new StorageError("stale");
        }
        current = stored;
      }
      if (change.kind === "delete") {
        checkImpact(
          change.approved,
          cashImpact(accounts, rows, today, current),
        );
        return [
          {
            kind: "delete",
            store: "transactions",
            id: change.id,
            expectedRevision: change.revision,
          },
        ];
      }
      const value = transactionInput(
        change.id,
        change.draft,
        accounts,
        categories,
        today,
        current,
      );
      const impact = cashImpact(accounts, rows, today, current, value);
      if (change.kind === "create")
        return [{ kind: "create", store: "transactions", value }];
      checkImpact(change.approved, impact);
      const update: Change = {
        kind: "update",
        store: "transactions",
        value,
        expectedRevision: change.revision,
      };
      return [update];
    },
  );
}
