import type { LocalRepository } from "../data/repository";
import type { Entity } from "../data/schema";
import { StorageError } from "../data/storage-error";
import { reportPeriod } from "../domain/calendar";
import {
  actualBalances,
  periodCashFlow,
  validatePostingDate,
} from "../domain/cash-flow";
import {
  goldTransactionAmount,
  normalizeGoldBrand,
  parseGoldWeight,
} from "../domain/gold";
import { parseRupiah, positiveRupiah } from "../domain/money";

type Opening = Entity<"goldOpenings">;
type Account = Entity<"accounts">;
type Transaction = Entity<"transactions">;
type GoldTransaction = Extract<Transaction, { gold: { brand: string } }>;
type GoldInput = Omit<GoldTransaction, "createdAt" | "updatedAt" | "revision">;

export class GoldInputError extends StorageError {
  readonly field: string;
  readonly brand?: string;
  readonly date?: string;
  constructor(field: string, message: string, brand?: string, date?: string) {
    super("invalid");
    this.message = message;
    this.field = field;
    this.brand = brand;
    this.date = date;
  }
}

/** Computes the full ledger in posting order, rejecting historical deficits. */
export function goldBalances(
  openings: readonly Opening[],
  transactions: readonly Transaction[],
) {
  const balances = new Map<string, bigint>();
  for (const row of openings) {
    if (balances.has(row.brand))
      throw new GoldInputError(
        "brand",
        "Saldo awal merek duplikat.",
        row.brand,
      );
    if (!Number.isSafeInteger(row.weightUnits) || row.weightUnits <= 0)
      throw new GoldInputError("weight", "Berat tidak valid.");
    balances.set(row.brand, BigInt(row.weightUnits));
  }
  const goldRows = transactions.filter(
    (row): row is GoldTransaction =>
      row.kind === "gold_buy" || row.kind === "gold_sell",
  );
  for (const row of goldRows.toSorted(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  )) {
    const current = balances.get(row.gold.brand) ?? 0n;
    const delta =
      BigInt(row.gold.weightUnits) * (row.kind === "gold_buy" ? 1n : -1n);
    const next = current + delta;
    if (next < 0n)
      throw new GoldInputError(
        "weight",
        `Saldo ${row.gold.brand} tidak cukup pada ${row.date}.`,
        row.gold.brand,
        row.date,
      );
    if (next > BigInt(Number.MAX_SAFE_INTEGER))
      throw new GoldInputError(
        "weight",
        "Saldo gram melewati batas aman.",
        row.gold.brand,
        row.date,
      );
    balances.set(row.gold.brand, next);
  }
  let total = 0n;
  const byBrand = new Map<string, number>();
  for (const [brand, units] of balances) {
    byBrand.set(brand, Number(units));
    total += units;
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER))
    throw new GoldInputError("weight", "Total gram melewati batas aman.");
  return { byBrand, total: Number(total) };
}

export interface GoldOpeningDraft {
  brand: string;
  weight: string;
  openingCost: string;
}
export interface GoldTransactionDraft {
  kind: "gold_buy" | "gold_sell";
  brand: string;
  weight: string;
  pricePerGram: string;
  accountId: string;
  date: string;
  notes: string;
}

export function brandAndWeight(brand: string, weight: string) {
  let normalized: string;
  try {
    normalized = normalizeGoldBrand(brand);
  } catch {
    throw new GoldInputError("brand", "Isi nama merek.");
  }
  let weightUnits: number;
  try {
    weightUnits = parseGoldWeight(weight);
  } catch {
    throw new GoldInputError(
      "weight",
      "Isi berat positif sampai empat desimal dalam batas aman.",
    );
  }
  return { brand: normalized, weightUnits };
}

export function goldOpeningInput(id: string, draft: GoldOpeningDraft) {
  const { brand, weightUnits } = brandAndWeight(draft.brand, draft.weight);
  let openingCost: number | null = null;
  if (draft.openingCost.trim()) {
    try {
      openingCost = positiveRupiah(parseRupiah(draft.openingCost));
    } catch {
      throw new GoldInputError(
        "openingCost",
        "Modal awal harus Rupiah positif dalam batas aman.",
      );
    }
  }
  return { id, brand, weightUnits, openingCost };
}

export function createGoldOpening(
  repo: LocalRepository,
  operationId: string,
  draft: GoldOpeningDraft,
) {
  return repo.commitWith(
    operationId,
    ["settings", "goldOpenings", "transactions"],
    async (read, { now }) => {
      const [settings, openings, rows] = await Promise.all([
        read.list("settings"),
        read.list("goldOpenings"),
        read.list("transactions"),
      ]);
      if (!settings.length) throw new StorageError("profile-required");
      const value = goldOpeningInput(crypto.randomUUID(), draft);
      if (openings.some((row) => row.brand === value.brand))
        throw new GoldInputError(
          "brand",
          "Saldo awal merek sudah ada.",
          value.brand,
        );
      goldBalances(
        [
          ...openings,
          {
            ...value,
            createdAt: now,
            updatedAt: now,
            revision: 1,
          },
        ],
        rows,
      );
      return [{ kind: "create", store: "goldOpenings", value }];
    },
  );
}

export function goldTransactionInput(
  accounts: readonly Account[],
  startDate: string,
  today: string,
  draft: GoldTransactionDraft,
  id: string,
): GoldInput {
  const { brand, weightUnits } = brandAndWeight(draft.brand, draft.weight);
  let pricePerGram: number;
  let amount: number;
  try {
    pricePerGram = positiveRupiah(parseRupiah(draft.pricePerGram));
    amount = goldTransactionAmount(weightUnits, pricePerGram);
  } catch {
    throw new GoldInputError(
      "pricePerGram",
      "Harga dan total harus Rupiah positif dalam batas aman.",
    );
  }
  const account = accounts.find((row) => row.id === draft.accountId);
  if (!account || account.archivedAt !== null)
    throw new GoldInputError("accountId", "Pilih rekening aktif.");
  try {
    validatePostingDate(draft.date, today, [account]);
    if (draft.date < startDate) throw new RangeError();
  } catch {
    throw new GoldInputError(
      "date",
      "Pilih tanggal sejak awal pembukuan dan rekening sampai hari ini.",
    );
  }
  const value: GoldInput = {
    id,
    kind: draft.kind,
    accountId: account.id,
    date: draft.date,
    notes: draft.notes.trim() || null,
    title: `${draft.kind === "gold_buy" ? "Beli" : "Jual"} emas ${brand}`,
    amount,
    fee: 0,
    categoryId: null,
    destinationId: null,
    liabilityId: null,
    gold: { brand, weightUnits, pricePerGram },
  };
  return value;
}

export interface GoldTransactionImpact {
  cash: { accountId: string; before: number; after: number };
  gold: { brand: string; before: number; after: number };
}

/** Preview and commit use this same function and the same ordering metadata. */
export function previewGoldTransaction(
  openings: readonly Opening[],
  rows: readonly Transaction[],
  accounts: readonly Account[],
  startDate: string,
  today: string,
  draft: GoldTransactionDraft,
  identity: { id: string; createdAt: string },
) {
  const value = goldTransactionInput(
    accounts,
    startDate,
    today,
    draft,
    identity.id,
  );
  const candidate: GoldTransaction = {
    ...value,
    createdAt: identity.createdAt,
    updatedAt: identity.createdAt,
    revision: 1,
  };
  const beforeGold = goldBalances(openings, rows);
  const afterGold = goldBalances(openings, [...rows, candidate]);
  const beforeCash =
    actualBalances(accounts, rows, today).byAccount.get(value.accountId) ?? 0;
  const nextRows = [...rows, candidate];
  const afterCash =
    actualBalances(accounts, nextRows, today).byAccount.get(value.accountId) ??
    0;
  periodCashFlow(nextRows, reportPeriod("monthly", today));
  periodCashFlow(nextRows, reportPeriod("monthly", draft.date));
  return {
    value,
    beforeGold,
    afterGold,
    cash: {
      accountId: value.accountId,
      before: beforeCash,
      after: afterCash,
      negative: afterCash < 0,
    },
  };
}

export function goldTransactionImpact(
  preview: Pick<
    ReturnType<typeof previewGoldTransaction>,
    "value" | "cash" | "beforeGold" | "afterGold"
  >,
): GoldTransactionImpact {
  const brand = preview.value.gold.brand;
  return {
    cash: {
      accountId: preview.cash.accountId,
      before: preview.cash.before,
      after: preview.cash.after,
    },
    gold: {
      brand,
      before: preview.beforeGold.byBrand.get(brand) ?? 0,
      after: preview.afterGold.byBrand.get(brand) ?? 0,
    },
  };
}

export function goldTransactionImpactsMatch(
  approved: GoldTransactionImpact,
  latest: GoldTransactionImpact,
) {
  return (
    approved.cash.accountId === latest.cash.accountId &&
    approved.cash.before === latest.cash.before &&
    approved.cash.after === latest.cash.after &&
    approved.gold.brand === latest.gold.brand &&
    approved.gold.before === latest.gold.before &&
    approved.gold.after === latest.gold.after
  );
}

export interface GoldTransactionCommitOptions {
  id?: string;
  approved?: GoldTransactionImpact;
}

export function createGoldTransaction(
  repo: LocalRepository,
  operationId: string,
  draft: GoldTransactionDraft,
  today: string,
  options: GoldTransactionCommitOptions = {},
) {
  return repo.commitWith(
    operationId,
    ["settings", "accounts", "goldOpenings", "transactions"],
    async (read, { now }) => {
      const [settings, accounts, openings, rows] = await Promise.all([
        read.list("settings"),
        read.list("accounts"),
        read.list("goldOpenings"),
        read.list("transactions"),
      ]);
      if (!settings[0]) throw new StorageError("profile-required");
      const result = previewGoldTransaction(
        openings,
        rows,
        accounts,
        settings[0].startDate,
        today,
        draft,
        { id: options.id ?? crypto.randomUUID(), createdAt: now },
      );
      if (
        options.approved &&
        !goldTransactionImpactsMatch(
          options.approved,
          goldTransactionImpact(result),
        )
      ) {
        throw new StorageError("balance-changed");
      }
      return [{ kind: "create", store: "transactions", value: result.value }];
    },
  );
}

export async function latestGoldTransactionPreview(
  repo: LocalRepository,
  draft: GoldTransactionDraft,
  today: string,
  identity: { id: string; createdAt: string },
) {
  const [settings, accounts, openings, rows] = await Promise.all([
    repo.list("settings"),
    repo.list("accounts"),
    repo.list("goldOpenings"),
    repo.list("transactions"),
  ]);
  if (!settings[0]) throw new StorageError("profile-required");
  return previewGoldTransaction(
    openings,
    rows,
    accounts,
    settings[0].startDate,
    today,
    draft,
    identity,
  );
}
