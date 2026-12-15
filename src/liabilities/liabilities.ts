import type { Change, LocalRepository } from "../data/repository";
import type { Entity } from "../data/schema";
import { StorageError } from "../data/storage-error";
import { assertCalendarDate, reportPeriod } from "../domain/calendar";
import {
  actualBalances,
  periodCashFlow,
  type CashTransaction,
} from "../domain/cash-flow";
import {
  splitInstallments,
  type Installment as ScheduleInstallment,
} from "../domain/installments";
import { parseRupiah, positiveRupiah } from "../domain/money";
import type { BalanceImpact } from "../transactions/cash-records";

export type Liability = Entity<"liabilities">;
export type InstallmentRow = Entity<"installments">;
export type PaymentRow = Entity<"payments">;
export type Transaction = Entity<"transactions">;
/** Stored loan_in row. The schema shares one variant with repayment, so the
 *  row shape is spelled out here instead of extracted by kind. */
export interface LoanInTransaction {
  id: string;
  kind: "loan_in";
  liabilityId: string;
  accountId: string;
  destinationId: null;
  categoryId: null;
  amount: number;
  fee: 0;
  date: string;
  title: string;
  notes: string | null;
  gold: null;
  createdAt: string;
  updatedAt: string;
  revision: number;
}
type Account = Entity<"accounts">;
type LoanInInput = Omit<
  LoanInTransaction,
  "createdAt" | "updatedAt" | "revision"
>;

export type LiabilityKind = Liability["kind"];
export type LiabilityOrigin = Liability["origin"];

export interface LiabilityDraft {
  kind: LiabilityKind;
  origin: LiabilityOrigin;
  party: string;
  title: string;
  recordedDate: string;
  totalDue: string;
  received: string;
  accountId: string;
  term: string;
  firstDueDate: string;
  noDueDate: boolean;
}

export class LiabilityInputError extends StorageError {
  readonly field: keyof LiabilityDraft;

  constructor(field: keyof LiabilityDraft, message: string) {
    super("invalid");
    this.field = field;
    this.message = message;
  }
}

export interface ParsedLiability {
  kind: LiabilityKind;
  origin: LiabilityOrigin;
  party: string;
  title: string;
  recordedDate: string;
  totalDue: number;
  term: number;
  firstDueDate: string | null;
  received: number | null;
  accountId: string | null;
  schedule: ScheduleInstallment[];
}

function readPositive(
  raw: string,
  field: keyof LiabilityDraft,
  message: string,
) {
  try {
    return positiveRupiah(parseRupiah(raw));
  } catch {
    throw new LiabilityInputError(field, message);
  }
}

function readCalendarDate(
  value: string,
  field: keyof LiabilityDraft,
  message: string,
) {
  try {
    assertCalendarDate(value);
  } catch {
    throw new LiabilityInputError(field, message);
  }
  return value;
}

/**
 * Validates a liability draft against the supplied accounts and returns the
 * normalized contract plus its installment schedule. `existingAccountId`
 * tolerates the disbursement account of an existing contract that has since
 * been archived when nothing about the disbursement changes; the impact
 * check in the commit planner still refuses any balance change on an
 * archived account.
 */
export function parseLiabilityDraft(
  draft: LiabilityDraft,
  accounts: readonly Account[],
  today: string,
  options?: { existingAccountId?: string },
): ParsedLiability {
  if (draft.kind !== "debt" && draft.kind !== "paylater") {
    throw new LiabilityInputError("kind", "Pilih jenis kewajiban.");
  }
  if (draft.origin !== "new" && draft.origin !== "existing") {
    throw new LiabilityInputError("origin", "Pilih status kewajiban.");
  }
  const party = draft.party.trim();
  if (!party) throw new LiabilityInputError("party", "Isi nama pihak.");
  const title = draft.title.trim();
  if (!title) throw new LiabilityInputError("title", "Isi judul kewajiban.");
  const recordedDate = readCalendarDate(
    draft.recordedDate,
    "recordedDate",
    "Isi tanggal pencatatan yang valid.",
  );
  readCalendarDate(today, "recordedDate", "Tanggal hari ini tidak valid.");
  if (recordedDate > today) {
    throw new LiabilityInputError(
      "recordedDate",
      "Tanggal pencatatan tidak boleh setelah hari ini.",
    );
  }
  const totalDue = readPositive(
    draft.totalDue,
    "totalDue",
    "Isi total tagihan lebih dari Rp0, tanpa pecahan dan dalam batas angka aman.",
  );
  const termText = draft.term.trim();
  if (!/^[0-9]+$/.test(termText)) {
    throw new LiabilityInputError(
      "term",
      "Isi tenor bulanan berupa bilangan bulat positif.",
    );
  }
  const term = Number(termText);
  if (!Number.isSafeInteger(term) || term < 1) {
    throw new LiabilityInputError(
      "term",
      "Isi tenor bulanan berupa bilangan bulat positif.",
    );
  }
  if (term > totalDue) {
    throw new LiabilityInputError(
      "term",
      "Tenor tidak boleh melebihi total tagihan karena setiap cicilan minimal Rp1.",
    );
  }

  const disbursement = draft.kind === "debt" && draft.origin === "new";
  let received: number | null = null;
  let accountId: string | null = null;
  if (disbursement) {
    received = readPositive(
      draft.received,
      "received",
      "Isi dana diterima lebih dari Rp0, tanpa pecahan dan dalam batas angka aman.",
    );
    if (received > totalDue) {
      throw new LiabilityInputError(
        "received",
        "Dana diterima tidak boleh melebihi total tagihan.",
      );
    }
    const account = accounts.find(({ id }) => id === draft.accountId);
    if (!account) {
      throw new LiabilityInputError("accountId", "Pilih rekening tujuan.");
    }
    if (
      account.archivedAt !== null &&
      account.id !== options?.existingAccountId
    ) {
      throw new LiabilityInputError(
        "accountId",
        "Pilih rekening tujuan yang aktif.",
      );
    }
    accountId = account.id;
    if (recordedDate < account.openingDate) {
      throw new LiabilityInputError(
        "recordedDate",
        "Tanggal pencatatan mendahului tanggal awal rekening tujuan.",
      );
    }
  }

  let firstDueDate: string | null = null;
  if (draft.kind === "paylater") {
    if (draft.noDueDate) {
      throw new LiabilityInputError(
        "firstDueDate",
        "PayLater wajib memiliki tanggal jatuh tempo.",
      );
    }
    firstDueDate = readCalendarDate(
      draft.firstDueDate,
      "firstDueDate",
      "Isi tanggal jatuh tempo pertama yang valid.",
    );
  } else if (draft.noDueDate) {
    if (term !== 1) {
      throw new LiabilityInputError(
        "noDueDate",
        "Utang tanpa tanggal hanya boleh untuk tenor 1 bulan.",
      );
    }
  } else {
    firstDueDate = readCalendarDate(
      draft.firstDueDate,
      "firstDueDate",
      "Isi tanggal jatuh tempo pertama yang valid.",
    );
  }
  if (
    firstDueDate !== null &&
    draft.origin === "new" &&
    firstDueDate < recordedDate
  ) {
    throw new LiabilityInputError(
      "firstDueDate",
      "Jatuh tempo pertama untuk kewajiban baru paling cepat pada tanggal pencatatan.",
    );
  }

  let schedule: ScheduleInstallment[];
  try {
    schedule = splitInstallments(totalDue, term, firstDueDate);
  } catch {
    throw new LiabilityInputError(
      firstDueDate === null ? "noDueDate" : "firstDueDate",
      "Jadwal cicilan tidak valid untuk total, tenor, dan tanggal tersebut.",
    );
  }
  return {
    kind: draft.kind,
    origin: draft.origin,
    party,
    title,
    recordedDate,
    totalDue,
    term,
    firstDueDate,
    received,
    accountId,
    schedule,
  };
}

export function liabilityFields(parsed: ParsedLiability) {
  return {
    kind: parsed.kind,
    origin: parsed.origin,
    party: parsed.party,
    title: parsed.title,
    recordedDate: parsed.recordedDate,
    totalDue: parsed.totalDue,
    term: parsed.term,
    firstDueDate: parsed.firstDueDate,
  };
}

export function loanInInput(
  id: string,
  liabilityId: string,
  parsed: ParsedLiability,
): LoanInInput {
  if (parsed.received === null || parsed.accountId === null) {
    throw new StorageError("invalid");
  }
  return {
    id,
    kind: "loan_in",
    liabilityId,
    accountId: parsed.accountId,
    destinationId: null,
    categoryId: null,
    amount: parsed.received,
    fee: 0,
    date: parsed.recordedDate,
    title: parsed.title,
    notes: null,
    gold: null,
  };
}

export function findLoanIn(
  transactions: readonly Transaction[],
  liabilityId: string,
): LoanInTransaction | undefined {
  const found = transactions.filter(
    (row): row is Extract<Transaction, { liabilityId: string }> =>
      row.kind === "loan_in" && row.liabilityId === liabilityId,
  );
  if (found.length > 1) throw new StorageError("invalid");
  return found[0] as LoanInTransaction | undefined;
}

function asCash(row: LoanInInput, createdAt: string): CashTransaction {
  return { ...row, createdAt };
}

/**
 * Balance effect of adding, replacing, or removing one loan_in row. Mirrors
 * cashImpact in cash-records.ts: it refuses changes to archived account
 * balances and verifies the monthly report stays representable.
 */
export function liabilityImpacts(
  accounts: readonly Account[],
  rows: readonly Transaction[],
  today: string,
  before?: LoanInTransaction,
  after?: LoanInInput,
): BalanceImpact[] {
  const changedRows: CashTransaction[] = before
    ? rows
        .filter(({ id }) => id !== before.id)
        .map((row) => row as unknown as CashTransaction)
    : rows.map((row) => row as unknown as CashTransaction);
  if (after) {
    changedRows.push(
      asCash(after, before?.createdAt ?? new Date().toISOString()),
    );
  }
  try {
    const oldBalances = actualBalances(accounts, rows, today).byAccount;
    const newBalances = actualBalances(accounts, changedRows, today).byAccount;
    const dates = new Set(
      [today, before?.date, after?.date].filter((date) => date !== undefined),
    );
    for (const date of dates)
      periodCashFlow(changedRows, reportPeriod("monthly", date));
    const ids = new Set(
      [before?.accountId, after?.accountId].filter(
        (id): id is string => typeof id === "string",
      ),
    );
    const impacts = [...ids].map((accountId) => ({
      accountId,
      before: oldBalances.get(accountId) ?? 0,
      after: newBalances.get(accountId) ?? 0,
    }));
    for (const impact of impacts) {
      const account = accounts.find(({ id }) => id === impact.accountId);
      if (
        account &&
        account.archivedAt !== null &&
        impact.before !== impact.after
      ) {
        throw new StorageError("account-archived");
      }
    }
    return impacts;
  } catch (error) {
    if (error instanceof StorageError) throw error;
    if (error instanceof RangeError) {
      throw new LiabilityInputError(
        "received",
        "Saldo atau laporan setelah perubahan melewati batas angka aman.",
      );
    }
    throw error;
  }
}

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

export function paidForLiability(
  liabilityId: string,
  payments: readonly PaymentRow[],
  transactions: readonly Transaction[],
) {
  const byId = new Map(transactions.map((row) => [row.id, row]));
  let paid = 0n;
  for (const payment of payments) {
    if (payment.liabilityId !== liabilityId) continue;
    const transaction = byId.get(payment.transactionId);
    if (!transaction || transaction.kind !== "repayment") continue;
    paid += BigInt(transaction.amount);
  }
  return Number(paid);
}

/** Applies the total paid to installments from the oldest sequence onward. */
export function allocateInstallments(
  installments: readonly InstallmentRow[],
  paidTotal: number,
) {
  let remainingPaid = paidTotal;
  return installments
    .toSorted((a, b) => a.sequence - b.sequence)
    .map((row) => {
      const applied = Math.min(remainingPaid, row.amount);
      remainingPaid -= applied;
      return { row, paid: applied, remaining: row.amount - applied };
    });
}

export interface LiabilitySummary {
  liability: Liability;
  installments: InstallmentRow[];
  loanIn?: LoanInTransaction;
  paid: number;
  remaining: number;
  allocations: ReturnType<typeof allocateInstallments>;
}

export function summarizeLiability(
  liability: Liability,
  installments: readonly InstallmentRow[],
  payments: readonly PaymentRow[],
  transactions: readonly Transaction[],
): LiabilitySummary {
  const own = installments.filter((row) => row.liabilityId === liability.id);
  const paid = paidForLiability(liability.id, payments, transactions);
  const allocations = allocateInstallments(own, paid);
  let remaining = 0n;
  for (const { remaining: value } of allocations) remaining += BigInt(value);
  return {
    liability,
    installments: own.toSorted((a, b) => a.sequence - b.sequence),
    loanIn: findLoanIn(transactions, liability.id),
    paid,
    remaining: Number(remaining),
    allocations,
  };
}

/** Total still owed across contracts; settled contracts contribute zero. */
export function activeObligations(
  liabilities: readonly Liability[],
  installments: readonly InstallmentRow[],
  payments: readonly PaymentRow[],
  transactions: readonly Transaction[],
) {
  let total = 0n;
  for (const liability of liabilities) {
    const summary = summarizeLiability(
      liability,
      installments,
      payments,
      transactions,
    );
    total += BigInt(summary.remaining);
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Kewajiban aktif melewati batas angka aman.");
  }
  return Number(total);
}

function installmentChanges(
  liabilityId: string,
  existing: readonly InstallmentRow[],
  schedule: ScheduleInstallment[],
): Change[] {
  const changes: Change[] = [];
  const bySequence = new Map(existing.map((row) => [row.sequence, row]));
  for (const item of schedule) {
    const current = bySequence.get(item.sequence);
    const value = {
      id: current?.id ?? crypto.randomUUID(),
      liabilityId,
      sequence: item.sequence,
      dueDate: item.dueDate,
      amount: item.amount,
    };
    if (!current) {
      changes.push({ kind: "create", store: "installments", value });
    } else if (
      current.amount !== item.amount ||
      current.dueDate !== item.dueDate
    ) {
      changes.push({
        kind: "update",
        store: "installments",
        value,
        expectedRevision: current.revision,
      });
    }
  }
  const kept = new Set(schedule.map((item) => item.sequence));
  for (const row of existing) {
    if (!kept.has(row.sequence)) {
      changes.push({
        kind: "delete",
        store: "installments",
        id: row.id,
        expectedRevision: row.revision,
      });
    }
  }
  return changes;
}

async function requireProfile(read: {
  list<S extends "settings">(store: S): Promise<Entity<S>[]>;
}) {
  const [profile] = await read.list("settings");
  if (!profile) throw new StorageError("profile-required");
  return profile;
}

export function createLiability(
  repo: LocalRepository,
  operationId: string,
  draft: LiabilityDraft,
  today: string,
) {
  return repo.commitWith(
    operationId,
    ["accounts", "liabilities", "installments", "transactions", "settings"],
    async (read) => {
      await requireProfile(read);
      const accounts = await read.list("accounts");
      const rows = await read.list("transactions");
      const parsed = parseLiabilityDraft(draft, accounts, today);
      const liabilityId = crypto.randomUUID();
      const changes: Change[] = [
        {
          kind: "create",
          store: "liabilities",
          value: { id: liabilityId, ...liabilityFields(parsed) },
        },
        ...parsed.schedule.map((item) => ({
          kind: "create" as const,
          store: "installments" as const,
          value: {
            id: crypto.randomUUID(),
            liabilityId,
            sequence: item.sequence,
            dueDate: item.dueDate,
            amount: item.amount,
          },
        })),
      ];
      if (parsed.received !== null) {
        const loan = loanInInput(crypto.randomUUID(), liabilityId, parsed);
        // Validates the resulting balances stay in the safe range.
        liabilityImpacts(accounts, rows, today, undefined, loan);
        changes.push({ kind: "create", store: "transactions", value: loan });
      }
      return changes;
    },
  );
}

function sameStructure(
  liability: Liability,
  loanIn: LoanInTransaction | undefined,
  parsed: ParsedLiability,
) {
  if (
    liability.kind !== parsed.kind ||
    liability.origin !== parsed.origin ||
    liability.recordedDate !== parsed.recordedDate ||
    liability.totalDue !== parsed.totalDue ||
    liability.term !== parsed.term ||
    liability.firstDueDate !== parsed.firstDueDate
  ) {
    return false;
  }
  if (parsed.received === null) return loanIn === undefined;
  return (
    loanIn !== undefined &&
    loanIn.amount === parsed.received &&
    loanIn.accountId === parsed.accountId &&
    loanIn.date === parsed.recordedDate
  );
}

export function updateLiability(
  repo: LocalRepository,
  operationId: string,
  liabilityId: string,
  expectedRevision: number,
  draft: LiabilityDraft,
  approved: readonly BalanceImpact[],
  today: string,
) {
  return repo.commitWith(
    operationId,
    [
      "accounts",
      "liabilities",
      "installments",
      "payments",
      "transactions",
      "settings",
    ],
    async (read) => {
      await requireProfile(read);
      const current = await read.get("liabilities", liabilityId);
      if (!current || current.revision !== expectedRevision) {
        throw new StorageError("stale");
      }
      const accounts = await read.list("accounts");
      const rows = await read.list("transactions");
      const payments = (await read.list("payments")).filter(
        (row) => row.liabilityId === liabilityId,
      );
      const loanIn = findLoanIn(rows, liabilityId);
      const parsed = parseLiabilityDraft(draft, accounts, today, {
        existingAccountId: loanIn?.accountId,
      });

      if (payments.length > 0 && !sameStructure(current, loanIn, parsed)) {
        throw new StorageError("liability-locked");
      }
      const hasPayments = payments.length > 0;

      const afterLoan =
        parsed.received !== null
          ? loanInInput(loanIn?.id ?? crypto.randomUUID(), liabilityId, parsed)
          : undefined;
      // Structure is unchanged when payments exist, so the disbursement
      // cannot move either and the approved impact must stay empty.
      const impacts = hasPayments
        ? []
        : liabilityImpacts(accounts, rows, today, loanIn, afterLoan);
      checkImpact(approved, impacts);

      const changes: Change[] = [
        {
          kind: "update",
          store: "liabilities",
          value: { id: liabilityId, ...liabilityFields(parsed) },
          expectedRevision: current.revision,
        },
      ];
      if (!hasPayments) {
        const existing = (await read.list("installments")).filter(
          (row) => row.liabilityId === liabilityId,
        );
        changes.push(
          ...installmentChanges(liabilityId, existing, parsed.schedule),
        );
        if (afterLoan && loanIn) {
          changes.push({
            kind: "update",
            store: "transactions",
            value: afterLoan,
            expectedRevision: loanIn.revision,
          });
        } else if (afterLoan) {
          changes.push({
            kind: "create",
            store: "transactions",
            value: afterLoan,
          });
        } else if (loanIn) {
          changes.push({
            kind: "delete",
            store: "transactions",
            id: loanIn.id,
            expectedRevision: loanIn.revision,
          });
        }
      }
      return changes;
    },
  );
}

export function deleteLiability(
  repo: LocalRepository,
  operationId: string,
  liabilityId: string,
  expectedRevision: number,
  approved: readonly BalanceImpact[],
  today: string,
) {
  return repo.commitWith(
    operationId,
    [
      "accounts",
      "liabilities",
      "installments",
      "payments",
      "transactions",
      "settings",
    ],
    async (read) => {
      await requireProfile(read);
      const current = await read.get("liabilities", liabilityId);
      if (!current || current.revision !== expectedRevision) {
        throw new StorageError("stale");
      }
      const payments = (await read.list("payments")).filter(
        (row) => row.liabilityId === liabilityId,
      );
      if (payments.length > 0) throw new StorageError("liability-locked");
      const accounts = await read.list("accounts");
      const rows = await read.list("transactions");
      const loanIn = findLoanIn(rows, liabilityId);
      checkImpact(
        approved,
        liabilityImpacts(accounts, rows, today, loanIn, undefined),
      );
      const installments = (await read.list("installments")).filter(
        (row) => row.liabilityId === liabilityId,
      );
      const changes: Change[] = installments.map((row) => ({
        kind: "delete" as const,
        store: "installments" as const,
        id: row.id,
        expectedRevision: row.revision,
      }));
      if (loanIn) {
        changes.push({
          kind: "delete",
          store: "transactions",
          id: loanIn.id,
          expectedRevision: loanIn.revision,
        });
      }
      changes.push({
        kind: "delete",
        store: "liabilities",
        id: liabilityId,
        expectedRevision: current.revision,
      });
      return changes;
    },
  );
}

/** Live preview data for the form, derived from the current profile. */
export function previewLiability(
  accounts: readonly Account[],
  rows: readonly Transaction[],
  today: string,
  draft: LiabilityDraft,
  existing?: {
    liability: Liability;
    installments: readonly InstallmentRow[];
    loanIn?: LoanInTransaction;
  },
) {
  const parsed = parseLiabilityDraft(draft, accounts, today, {
    existingAccountId: existing?.loanIn?.accountId,
  });
  const liabilityId = existing?.liability.id ?? "preview";
  const afterLoan =
    parsed.received !== null
      ? loanInInput(
          existing?.loanIn?.id ?? "00000000-0000-4000-8000-000000000000",
          liabilityId,
          parsed,
        )
      : undefined;
  const impacts = liabilityImpacts(
    accounts,
    rows,
    today,
    existing?.loanIn,
    afterLoan,
  );
  const installments = parsed.schedule.map((item) => {
    const current = existing?.installments.find(
      (row) => row.sequence === item.sequence,
    );
    return {
      id: current?.id ?? `preview-${item.sequence}`,
      liabilityId,
      sequence: item.sequence,
      dueDate: item.dueDate,
      amount: item.amount,
      createdAt: current?.createdAt ?? new Date().toISOString(),
      updatedAt: current?.updatedAt ?? new Date().toISOString(),
      revision: current?.revision ?? 1,
    } satisfies InstallmentRow;
  });
  return { parsed, impacts, installments, afterLoan };
}
