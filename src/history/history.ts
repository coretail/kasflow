import type { Entity } from "../data/schema";
import { assertCalendarDate } from "../domain/calendar";

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function historyDate(value: string) {
  return dateFormat.format(new Date(`${value}T00:00:00Z`));
}

type Transaction = Entity<"transactions">;
type Liability = Entity<"liabilities">;

export const historyKinds = {
  expense: "Pengeluaran",
  income: "Pemasukan",
  transfer: "Transfer",
  debt: "Utang",
  paylater: "PayLater",
  repayment: "Pembayaran tagihan",
  gold_buy: "Beli emas",
  gold_sell: "Jual emas",
} as const;

export type HistoryKind = keyof typeof historyKinds;

export interface HistoryEntry {
  id: string;
  kind: HistoryKind;
  date: string;
  createdAt: string;
  title: string;
  notes: string | null;
  party: string | null;
  accountId: string | null;
  destinationId: string | null;
  categoryId: string | null;
  amount: number;
  fee: number;
  cash: boolean;
  transaction?: Transaction;
  liability?: Liability;
}

export interface HistoryFilters {
  query: string;
  kind: HistoryKind | "";
  categoryId: string;
  accountId: string;
  from: string;
  to: string;
}

export const emptyHistoryFilters: HistoryFilters = {
  query: "",
  kind: "",
  categoryId: "",
  accountId: "",
  from: "",
  to: "",
};

export function historyEntries(
  transactions: readonly Transaction[],
  liabilities: readonly Liability[],
): HistoryEntry[] {
  const byId = new Map(
    liabilities.map((liability) => [liability.id, liability]),
  );
  const disbursed = new Set(
    transactions
      .filter((row) => row.kind === "loan_in")
      .map((row) => row.liabilityId),
  );
  const entries: HistoryEntry[] = transactions.map((row) => {
    const liability = row.liabilityId ? byId.get(row.liabilityId) : undefined;
    const kind =
      row.kind === "loan_in" ? (liability?.kind ?? "debt") : row.kind;
    return {
      ...row,
      kind,
      party: liability?.party ?? null,
      amount:
        row.kind === "expense" ||
        row.kind === "repayment" ||
        row.kind === "gold_buy"
          ? -row.amount
          : row.amount,
      cash: true,
      transaction: row,
      liability,
    };
  });

  for (const liability of liabilities) {
    // A disbursement already represents the new debt in the cash ledger.
    if (disbursed.has(liability.id)) continue;
    entries.push({
      id: `liability-${liability.id}`,
      kind: liability.kind,
      date: liability.recordedDate,
      createdAt: liability.createdAt,
      title: liability.title,
      party: liability.party,
      notes: null,
      accountId: null,
      destinationId: null,
      categoryId: null,
      amount: liability.totalDue,
      fee: 0,
      cash: false,
      liability,
    });
  }

  return entries.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      (b.transaction?.id ?? b.liability?.id ?? b.id).localeCompare(
        a.transaction?.id ?? a.liability?.id ?? a.id,
      ),
  );
}

export function historyDateError({ from, to }: HistoryFilters): string | null {
  try {
    if (from) assertCalendarDate(from);
    if (to) assertCalendarDate(to);
  } catch {
    return "Masukkan tanggal yang valid.";
  }
  return from && to && from > to
    ? "Tanggal mulai harus sebelum atau sama dengan tanggal akhir."
    : null;
}

const searchKey = (text: string) =>
  text.normalize("NFC").trim().toLocaleLowerCase("id-ID");

export function matchingHistory(
  entries: readonly HistoryEntry[],
  filters: HistoryFilters,
) {
  if (historyDateError(filters)) return [];
  const query = searchKey(filters.query);
  return entries.filter(
    (entry) =>
      (!query ||
        [entry.title, entry.notes, entry.party].some(
          (value) => value && searchKey(value).includes(query),
        )) &&
      (!filters.kind || entry.kind === filters.kind) &&
      (!filters.categoryId || entry.categoryId === filters.categoryId) &&
      (!filters.accountId ||
        entry.accountId === filters.accountId ||
        entry.destinationId === filters.accountId) &&
      (!filters.from || entry.date >= filters.from) &&
      (!filters.to || entry.date <= filters.to),
  );
}

export function historyGroups(entries: readonly HistoryEntry[]) {
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    const group = groups.get(entry.date);
    if (group) group.push(entry);
    else groups.set(entry.date, [entry]);
  }
  return groups;
}
