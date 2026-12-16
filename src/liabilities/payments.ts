import type {
  Change,
  LocalRepository,
  RepositoryReader,
} from "../data/repository";
import type { Entity } from "../data/schema";
import { StorageError } from "../data/storage-error";
import { assertCalendarDate } from "../domain/calendar";
import { parseRupiah, positiveRupiah } from "../domain/money";
import type { BalanceImpact } from "../transactions/cash-records";
import {
  allocatePayments,
  liabilityImpacts,
  LiabilityInputError,
  type InstallmentRow,
  type Liability,
  type PaymentRow,
  type RepaymentTransaction,
  type Transaction,
} from "./liabilities";

export type { RepaymentTransaction };

type Account = Entity<"accounts">;
type RepaymentInput = Omit<
  RepaymentTransaction,
  "createdAt" | "updatedAt" | "revision"
>;

export interface PaymentDraft {
  amount: string;
  accountId: string;
  date: string;
  notes: string;
}

export class PaymentInputError extends StorageError {
  readonly field: keyof PaymentDraft;

  constructor(field: keyof PaymentDraft, message: string) {
    super("invalid");
    this.field = field;
    this.message = message;
  }
}

export interface ParsedPayment {
  amount: number;
  accountId: string;
  date: string;
  notes: string | null;
}

/**
 * Validates one payment against the latest known remaining obligation.
 * `remaining` must come from allocatePayments() over the freshest rows.
 */
export function parsePaymentDraft(
  draft: PaymentDraft,
  accounts: readonly Account[],
  liability: Pick<Liability, "recordedDate">,
  remaining: number,
  today: string,
): ParsedPayment {
  let amount: number;
  try {
    amount = positiveRupiah(parseRupiah(draft.amount));
  } catch {
    throw new PaymentInputError(
      "amount",
      "Isi nominal pembayaran lebih dari Rp0, tanpa pecahan dan dalam batas angka aman.",
    );
  }
  if (remaining <= 0) {
    throw new PaymentInputError(
      "amount",
      "Tagihan ini sudah lunas. Batalkan pembayaran lain bila ingin mengubah pembayaran.",
    );
  }
  if (amount > remaining) {
    throw new PaymentInputError(
      "amount",
      "Nominal pembayaran melebihi sisa kewajiban.",
    );
  }
  const account = accounts.find(({ id }) => id === draft.accountId);
  if (!account || account.archivedAt !== null) {
    throw new PaymentInputError(
      "accountId",
      "Pilih rekening pembayaran yang aktif.",
    );
  }
  try {
    assertCalendarDate(draft.date);
    assertCalendarDate(today);
  } catch {
    throw new PaymentInputError("date", "Isi tanggal pembayaran yang valid.");
  }
  if (draft.date > today) {
    throw new PaymentInputError(
      "date",
      "Tanggal pembayaran tidak boleh setelah hari ini.",
    );
  }
  if (draft.date < liability.recordedDate) {
    throw new PaymentInputError(
      "date",
      "Tanggal pembayaran mendahului tanggal pencatatan tagihan.",
    );
  }
  if (draft.date < account.openingDate) {
    throw new PaymentInputError(
      "date",
      "Tanggal pembayaran mendahului tanggal awal rekening.",
    );
  }
  return {
    amount,
    accountId: account.id,
    date: draft.date,
    notes: draft.notes.trim() || null,
  };
}

export function repaymentTitle(liabilityTitle: string) {
  return `Pembayaran ${liabilityTitle}`;
}

export function repaymentInput(
  id: string,
  liability: Liability,
  parsed: ParsedPayment,
): RepaymentInput {
  return {
    id,
    kind: "repayment",
    liabilityId: liability.id,
    accountId: parsed.accountId,
    destinationId: null,
    categoryId: null,
    amount: parsed.amount,
    fee: 0,
    date: parsed.date,
    title: repaymentTitle(liability.title),
    notes: parsed.notes,
    gold: null,
  };
}

export function isRepayment(row: Transaction): row is Extract<
  Transaction,
  { liabilityId: string }
> & {
  kind: "repayment";
} {
  return row.kind === "repayment";
}

function asRepayment(row: Transaction): RepaymentTransaction {
  return row as unknown as RepaymentTransaction;
}

interface ContractState {
  liability: Liability;
  installments: InstallmentRow[];
  payments: PaymentRow[];
  transactions: Transaction[];
  remaining: number;
  result: ReturnType<typeof allocatePayments>;
}

async function readContract(
  read: RepositoryReader,
  liabilityId: string,
  excludeTransactionId?: string,
): Promise<ContractState> {
  const liability = await read.get("liabilities", liabilityId);
  if (!liability) throw new StorageError("invalid");
  const [installments, payments, transactions] = await Promise.all([
    read.list("installments"),
    read.list("payments"),
    read.list("transactions"),
  ]);
  const filtered =
    excludeTransactionId === undefined
      ? transactions
      : transactions.filter(({ id }) => id !== excludeTransactionId);
  const filteredPayments =
    excludeTransactionId === undefined
      ? payments
      : payments.filter((row) => row.transactionId !== excludeTransactionId);
  const result = allocatePayments(
    liability,
    installments,
    filteredPayments,
    filtered,
  );
  return {
    liability,
    installments,
    payments,
    transactions,
    remaining: result.remaining,
    result,
  };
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

/** liabilityImpacts, with overflow reported against the payment amount. */
function paymentImpacts(
  accounts: readonly Account[],
  rows: readonly Transaction[],
  today: string,
  before: RepaymentTransaction | undefined,
  after: RepaymentInput | undefined,
): BalanceImpact[] {
  try {
    return liabilityImpacts(accounts, rows, today, before, after);
  } catch (error) {
    if (error instanceof LiabilityInputError) {
      throw new PaymentInputError("amount", error.message);
    }
    throw error;
  }
}

const paymentStores = [
  "accounts",
  "installments",
  "liabilities",
  "payments",
  "transactions",
  "settings",
] as const;

/**
 * Records one repayment. `expectedRemaining` is only supplied by the
 * settlement flow: when the remaining obligation changed since the user
 * confirmed, the payment is rejected so nothing is charged silently.
 */
export function createPayment(
  repo: LocalRepository,
  operationId: string,
  liabilityId: string,
  expectedLiabilityRevision: number,
  draft: PaymentDraft,
  expectedRemaining: number | undefined,
  approved: readonly BalanceImpact[] | undefined,
  today: string,
) {
  return repo.commitWith(operationId, [...paymentStores], async (read) => {
    const settings = await read.list("settings");
    if (!settings.length) throw new StorageError("profile-required");
    const state = await readContract(read, liabilityId);
    if (state.liability.revision !== expectedLiabilityRevision) {
      throw new StorageError("stale");
    }
    if (
      expectedRemaining !== undefined &&
      expectedRemaining !== state.remaining
    ) {
      throw new PaymentInputError(
        "amount",
        "Sisa tagihan berubah sejak pratinjau. Tinjau kembali sebelum membayar.",
      );
    }
    const accounts = await read.list("accounts");
    const parsed = parsePaymentDraft(
      draft,
      accounts,
      state.liability,
      state.remaining,
      today,
    );
    // Settlement is only supplied with `expectedRemaining`; its amount must
    // retire the whole latest remaining, never a partial balance.
    if (expectedRemaining !== undefined && parsed.amount !== state.remaining) {
      throw new PaymentInputError(
        "amount",
        "Pelunasan harus sama dengan seluruh sisa tagihan.",
      );
    }
    const repayment = repaymentInput(
      crypto.randomUUID(),
      state.liability,
      parsed,
    );
    const impacts = paymentImpacts(
      accounts,
      state.transactions,
      today,
      undefined,
      repayment,
    );
    if (approved !== undefined) checkImpact(approved, impacts);
    const changes: Change[] = [
      { kind: "create", store: "transactions", value: repayment },
      {
        kind: "create",
        store: "payments",
        value: {
          id: crypto.randomUUID(),
          liabilityId,
          transactionId: repayment.id,
        },
      },
    ];
    return changes;
  });
}

export function updatePayment(
  repo: LocalRepository,
  operationId: string,
  paymentId: string,
  expectedTransactionRevision: number,
  draft: PaymentDraft,
  approved: readonly BalanceImpact[],
  today: string,
) {
  return repo.commitWith(operationId, [...paymentStores], async (read) => {
    const settings = await read.list("settings");
    if (!settings.length) throw new StorageError("profile-required");
    const payment = await read.get("payments", paymentId);
    if (!payment) throw new StorageError("stale");
    const stored = await read.get("transactions", payment.transactionId);
    if (
      !stored ||
      stored.kind !== "repayment" ||
      stored.liabilityId !== payment.liabilityId ||
      stored.revision !== expectedTransactionRevision
    ) {
      throw new StorageError("stale");
    }
    const before = asRepayment(stored);
    // The edited payment is excluded so its amount is validated against the
    // obligation it replaces, then every allocation is recomputed.
    const state = await readContract(read, payment.liabilityId, before.id);
    const accounts = await read.list("accounts");
    const parsed = parsePaymentDraft(
      draft,
      accounts,
      state.liability,
      state.remaining,
      today,
    );
    const after = repaymentInput(before.id, state.liability, parsed);
    checkImpact(
      approved,
      paymentImpacts(accounts, state.transactions, today, before, after),
    );
    return [
      {
        kind: "update",
        store: "transactions",
        value: after,
        expectedRevision: before.revision,
      } satisfies Change,
    ];
  });
}

export function deletePayment(
  repo: LocalRepository,
  operationId: string,
  paymentId: string,
  expectedTransactionRevision: number,
  approved: readonly BalanceImpact[],
  today: string,
) {
  return repo.commitWith(operationId, [...paymentStores], async (read) => {
    const settings = await read.list("settings");
    if (!settings.length) throw new StorageError("profile-required");
    const payment = await read.get("payments", paymentId);
    if (!payment) throw new StorageError("stale");
    const stored = await read.get("transactions", payment.transactionId);
    if (
      !stored ||
      stored.kind !== "repayment" ||
      stored.liabilityId !== payment.liabilityId ||
      stored.revision !== expectedTransactionRevision
    ) {
      throw new StorageError("stale");
    }
    const before = asRepayment(stored);
    const accounts = await read.list("accounts");
    const transactions = await read.list("transactions");
    checkImpact(
      approved,
      paymentImpacts(accounts, transactions, today, before, undefined),
    );
    return [
      {
        kind: "delete",
        store: "payments",
        id: payment.id,
        expectedRevision: payment.revision,
      },
      {
        kind: "delete",
        store: "transactions",
        id: before.id,
        expectedRevision: before.revision,
      },
    ] satisfies Change[];
  });
}

/**
 * Preview for the payment form: validates against the snapshot, then shows
 * the balance effect and the allocation result after the payment.
 */
export function previewPayment(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  liability: Liability,
  installments: readonly InstallmentRow[],
  payments: readonly PaymentRow[],
  today: string,
  draft: PaymentDraft,
  options?: {
    before?: RepaymentTransaction;
    /** Exclude this repayment from the remaining calculation (editing). */
    excludeTransactionId?: string;
  },
) {
  const filteredTransactions = options?.excludeTransactionId
    ? transactions.filter(({ id }) => id !== options.excludeTransactionId)
    : transactions;
  const filteredPayments = options?.excludeTransactionId
    ? payments.filter(
        (row) => row.transactionId !== options.excludeTransactionId,
      )
    : payments;
  const base = allocatePayments(
    liability,
    installments,
    filteredPayments,
    filteredTransactions,
  );
  const parsed = parsePaymentDraft(
    draft,
    accounts,
    liability,
    base.remaining,
    today,
  );
  const after = repaymentInput(
    options?.before?.id ?? "00000000-0000-4000-8000-000000000000",
    liability,
    parsed,
  );
  const impacts = paymentImpacts(
    accounts,
    transactions,
    today,
    options?.before,
    after,
  );
  const syntheticCreatedAt =
    options?.before?.createdAt ?? new Date().toISOString();
  const syntheticTx: Transaction = {
    ...(after as unknown as Transaction),
    createdAt: syntheticCreatedAt,
    updatedAt: syntheticCreatedAt,
    revision: 1,
  } as Transaction;
  const afterResult = allocatePayments(
    liability,
    installments,
    [
      ...filteredPayments,
      {
        id: options?.before
          ? (payments.find((row) => row.transactionId === options.before?.id)
              ?.id ?? "00000000-0000-4000-8000-000000000001")
          : "00000000-0000-4000-8000-000000000001",
        liabilityId: liability.id,
        transactionId: after.id,
        createdAt: syntheticCreatedAt,
        updatedAt: syntheticCreatedAt,
        revision: 1,
      },
    ],
    [...filteredTransactions, syntheticTx],
  );
  return {
    parsed,
    impacts,
    before: base,
    after: afterResult,
    repayment: after,
  };
}
