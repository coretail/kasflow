import type {
  Change,
  LocalRepository,
  RepositoryReader,
} from "../data/repository";
import type { Entity } from "../data/schema";
import { StorageError } from "../data/storage-error";
import { assertCalendarDate, todayInJakarta } from "../domain/calendar";
import { accountBalance, actualBalances } from "../domain/cash-flow";
import { parseRupiah } from "../domain/money";

type Account = Entity<"accounts">;
type CashTransaction = Entity<"transactions">;

const categories = {
  income: ["Gaji", "Bonus", "Freelance", "Penjualan", "Lainnya"],
  expense: [
    "Makanan & minuman",
    "Transportasi",
    "Belanja",
    "Tagihan",
    "Kesehatan",
    "Hiburan",
    "Pendidikan",
    "Rumah",
    "Biaya admin",
    "Lainnya",
  ],
} as const;

export interface AccountDraft {
  name: string;
  openingDate: string;
  openingBalance: string;
}

export class AccountInputError extends StorageError {
  readonly field: keyof AccountDraft;

  constructor(field: keyof AccountDraft, message: string) {
    super("invalid");
    this.field = field;
    this.message = message;
  }
}

export function parseAccountDraft(
  draft: AccountDraft,
  today: string,
  earliest?: string,
) {
  const name = draft.name.trim();
  if (!name) throw new AccountInputError("name", "Isi nama rekening.");
  try {
    assertCalendarDate(draft.openingDate);
  } catch {
    throw new AccountInputError("openingDate", "Isi tanggal awal yang valid.");
  }
  if (draft.openingDate > today)
    throw new AccountInputError(
      "openingDate",
      "Tanggal awal tidak boleh setelah hari ini.",
    );
  if (earliest && draft.openingDate < earliest) {
    throw new AccountInputError(
      "openingDate",
      "Tanggal awal rekening tidak boleh sebelum tanggal mulai pembukuan.",
    );
  }
  let openingBalance: number;
  try {
    openingBalance = parseRupiah(draft.openingBalance);
  } catch {
    throw new AccountInputError(
      "openingBalance",
      "Isi nominal Rupiah tanpa pecahan dan dalam batas angka yang aman.",
    );
  }
  return { name, openingDate: draft.openingDate, openingBalance };
}

export async function readProfile(
  read: Pick<RepositoryReader, "list">,
  today: string = todayInJakarta(new Date()),
) {
  const [
    settings,
    accounts,
    transactions,
    categoryRows,
    liabilities,
    installments,
    payments,
    goldOpenings,
    goldManualPrices,
  ] = await Promise.all([
    read.list("settings"),
    read.list("accounts"),
    read.list("transactions"),
    read.list("categories"),
    read.list("liabilities"),
    read.list("installments"),
    read.list("payments"),
    read.list("goldOpenings"),
    read.list("goldManualPrices"),
  ]);
  return {
    settings: settings[0],
    accounts,
    transactions,
    categories: categoryRows,
    liabilities,
    installments,
    payments,
    goldOpenings,
    goldManualPrices,
    balances: actualBalances(accounts, transactions, today),
  };
}

export type Profile = Awaited<ReturnType<typeof readProfile>>;

function initialCategories(): Change[] {
  return (["income", "expense"] as const).flatMap((kind) =>
    categories[kind].map((name) => ({
      kind: "create",
      store: "categories",
      value: {
        id: crypto.randomUUID(),
        kind,
        name,
        systemKey: name === "Biaya admin" ? "admin_fee" : null,
        archivedAt: null,
      },
    })),
  );
}

function checkCombinedBalance(
  accounts: Parameters<typeof actualBalances>[0],
  transactions: readonly CashTransaction[],
  today: string,
) {
  try {
    actualBalances(accounts, transactions, today);
  } catch (error) {
    if (error instanceof RangeError) {
      throw new AccountInputError(
        "openingBalance",
        "Saldo keseluruhan tidak dapat dihitung dalam batas angka yang aman.",
      );
    }
    throw error;
  }
}

export function startProfile(
  repo: LocalRepository,
  operationId: string,
  draft: AccountDraft,
  today: string,
) {
  const input = parseAccountDraft(draft, today);
  return repo.commitWith(
    operationId,
    ["settings", "accounts", "categories"],
    async (read) => {
      if ((await read.list("settings")).length)
        throw new StorageError("profile-exists");
      return [
        {
          kind: "create",
          store: "settings",
          value: {
            id: crypto.randomUUID(),
            scope: "local",
            startDate: input.openingDate,
            currency: "IDR",
            timeZone: "Asia/Jakarta",
            schemaVersion: 1,
          },
        },
        {
          kind: "create",
          store: "accounts",
          value: { ...input, id: crypto.randomUUID(), archivedAt: null },
        },
        ...initialCategories(),
      ];
    },
  );
}

async function requireProfile(read: RepositoryReader) {
  const [profile] = await read.list("settings");
  if (!profile) throw new StorageError("profile-required");
  return profile;
}

export function addAccount(
  repo: LocalRepository,
  operationId: string,
  draft: AccountDraft,
  today: string,
) {
  return repo.commitWith(
    operationId,
    ["settings", "accounts", "transactions"],
    async (read) => {
      const { startDate } = await requireProfile(read);
      const input = parseAccountDraft(draft, today, startDate);
      const value = { ...input, id: crypto.randomUUID(), archivedAt: null };
      checkCombinedBalance(
        [...(await read.list("accounts")), value],
        await read.list("transactions"),
        today,
      );
      return [{ kind: "create", store: "accounts", value }];
    },
  );
}

async function requireActiveAccount(
  read: RepositoryReader,
  id: string,
  revision: number,
) {
  const current = await read.get("accounts", id);
  if (!current || current.revision !== revision)
    throw new StorageError("stale");
  if (current.archivedAt !== null) throw new StorageError("account-archived");
  return current;
}

export function previewCorrection(
  account: Account,
  transactions: readonly CashTransaction[],
  draft: AccountDraft,
  today: string,
  earliest: string,
) {
  const updated = parseAccountDraft(draft, today, earliest);
  const related = transactions.filter(
    (row) => row.accountId === account.id || row.destinationId === account.id,
  );
  if (related.length && updated.openingDate !== account.openingDate)
    throw new StorageError("opening-date-locked");
  try {
    return {
      before: accountBalance(account, related, today),
      after: accountBalance({ ...account, ...updated }, related, today),
      value: { ...updated, id: account.id, archivedAt: null },
    };
  } catch (error) {
    if (error instanceof RangeError) {
      throw new AccountInputError(
        "openingBalance",
        "Saldo hasil koreksi melewati batas angka yang aman.",
      );
    }
    throw error;
  }
}

export function correctAccount(
  repo: LocalRepository,
  operationId: string,
  account: Account,
  draft: AccountDraft,
  preview: { before: number; after: number },
  today: string,
) {
  return repo.commitWith(
    operationId,
    ["accounts", "transactions", "settings"],
    async (read) => {
      const { startDate } = await requireProfile(read);
      const current = await requireActiveAccount(
        read,
        account.id,
        account.revision,
      );
      const related = await read.accountTransactions(account.id);
      const confirmed = previewCorrection(
        current,
        related,
        draft,
        today,
        startDate,
      );
      if (
        confirmed.before !== preview.before ||
        confirmed.after !== preview.after
      )
        throw new StorageError("balance-changed");
      checkCombinedBalance(
        (await read.list("accounts")).map((row) =>
          row.id === current.id ? confirmed.value : row,
        ),
        await read.list("transactions"),
        today,
      );
      return [
        {
          kind: "update",
          store: "accounts",
          expectedRevision: current.revision,
          value: confirmed.value,
        },
      ];
    },
  );
}

export function archiveAccount(
  repo: LocalRepository,
  operationId: string,
  account: Account,
  now: Date,
) {
  return repo.commitWith(
    operationId,
    ["accounts", "transactions"],
    async (read) => {
      const current = await requireActiveAccount(
        read,
        account.id,
        account.revision,
      );
      const related = await read.accountTransactions(account.id);
      if (accountBalance(current, related, todayInJakarta(now)) !== 0)
        throw new StorageError("nonzero-balance");
      return [
        {
          kind: "update",
          store: "accounts",
          expectedRevision: current.revision,
          value: {
            id: current.id,
            name: current.name,
            openingDate: current.openingDate,
            openingBalance: current.openingBalance,
            archivedAt: now.toISOString(),
          },
        },
      ];
    },
  );
}
