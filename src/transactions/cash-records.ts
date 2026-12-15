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
import {
  addRupiah,
  nonnegativeRupiah,
  parseRupiah,
  positiveRupiah,
} from "../domain/money";

type Account = Entity<"accounts">;
type Category = Entity<"categories">;
type Transaction = Entity<"transactions">;
export type DailyTransaction = Extract<
  Transaction,
  { kind: "income" | "expense" }
>;
export type DailyKind = DailyTransaction["kind"];
export type TransferTransaction = Extract<Transaction, { kind: "transfer" }>;
export type EditableCash = DailyTransaction | TransferTransaction;
type Input =
  | Omit<DailyTransaction, "createdAt" | "updatedAt" | "revision">
  | Omit<TransferTransaction, "createdAt" | "updatedAt" | "revision">;

export interface CashDraft {
  kind: EditableCash["kind"];
  amount: string;
  title: string;
  accountId: string;
  categoryId: string;
  destinationId?: string;
  fee?: string;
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

export function isEditableCash(row: Transaction): row is EditableCash {
  return isDailyTransaction(row) || row.kind === "transfer";
}

export function latestFirst(rows: readonly Transaction[]) {
  return rows.toSorted(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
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

function readAmount(raw: string) {
  try {
    return positiveRupiah(parseRupiah(raw));
  } catch {
    throw new CashInputError(
      "amount",
      "Isi nominal Rupiah lebih dari Rp0, tanpa pecahan dan dalam batas angka aman.",
    );
  }
}

export function transferAmounts(rawAmount: string, rawFee = "") {
  const amount = readAmount(rawAmount);
  try {
    const fee = rawFee.trim() ? nonnegativeRupiah(parseRupiah(rawFee)) : 0;
    return { amount, fee, debit: addRupiah(amount, fee) };
  } catch {
    throw new CashInputError(
      "fee",
      "Isi biaya Rupiah mulai dari Rp0. Nominal ditambah biaya harus dalam batas angka aman.",
    );
  }
}

export function transactionInput(
  id: string,
  draft: CashDraft,
  accounts: readonly Account[],
  categories: readonly Category[],
  today: string,
  previous?: EditableCash,
): Input {
  const amount = readAmount(draft.amount);
  const title = draft.title.trim();
  if (!title) throw new CashInputError("title", "Isi judul transaksi.");
  if (draft.kind === "transfer") {
    const account = accounts.find(({ id }) => id === draft.accountId);
    if (!account || account.archivedAt !== null)
      throw new CashInputError("accountId", "Pilih rekening asal yang aktif.");
    const destination = accounts.find(({ id }) => id === draft.destinationId);
    if (!destination || destination.archivedAt !== null)
      throw new CashInputError(
        "destinationId",
        "Pilih rekening tujuan yang aktif.",
      );
    if (destination.id === account.id)
      throw new CashInputError(
        "destinationId",
        "Rekening tujuan harus berbeda dari rekening asal.",
      );
    const { fee } = transferAmounts(draft.amount, draft.fee);
    try {
      validatePostingDate(draft.date, today, [account, destination]);
    } catch {
      throw new CashInputError(
        "date",
        "Pilih tanggal sejak kedua rekening tersedia sampai hari ini.",
      );
    }
    return {
      id,
      kind: "transfer",
      title,
      amount,
      fee,
      accountId: account.id,
      destinationId: destination.id,
      categoryId: null,
      liabilityId: null,
      gold: null,
      date: draft.date,
      notes: draft.notes.trim() || null,
    };
  }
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
  before?: EditableCash,
  after?: Input,
): BalanceImpact[] {
  const affectedIds = (row?: {
    accountId: string;
    destinationId?: string | null;
  }) =>
    [row?.accountId, row?.destinationId].filter(
      (id): id is string => typeof id === "string",
    );
  if (
    affectedIds(before).some(
      (id) => accounts.find((row) => row.id === id)?.archivedAt !== null,
    )
  ) {
    throw new StorageError("account-archived");
  }
  const changedRows: CashTransaction[] = before
    ? rows.filter(({ id }) => id !== before.id)
    : [...rows];
  if (after) {
    // Order the incoming row as the commit will store it: an edited row
    // keeps its original createdAt in the repository, and a new row is
    // stamped when the write transaction runs, after this preview.
    changedRows.push({
      ...after,
      createdAt: before?.createdAt ?? new Date().toISOString(),
    });
  }
  try {
    const oldBalances = actualBalances(accounts, rows, today).byAccount;
    const newBalances = actualBalances(accounts, changedRows, today).byAccount;
    // The current report and any edited month must remain representable after the write.
    const dates = new Set(
      [today, before?.date, after?.date].filter((date) => date !== undefined),
    );
    for (const date of dates)
      periodCashFlow(changedRows, reportPeriod("monthly", date));
    const ids = new Set([...affectedIds(before), ...affectedIds(after)]);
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
      let current: EditableCash | undefined;
      if (change.kind !== "create") {
        if (
          !stored ||
          !isEditableCash(stored) ||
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
      if (
        current &&
        (current.kind === "transfer") !== (change.draft.kind === "transfer")
      ) {
        throw new CashInputError(
          "kind",
          "Jenis transfer terkunci saat mengubah transaksi.",
        );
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
