import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { Link, useBeforeUnload, useBlocker, useNavigate } from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import { formatRupiahInput } from "../domain/money";
import { useBeforeInputSelection } from "../useBeforeInputSelection";
import { useCaretRestore } from "../useCaretRestore";
import { useJakartaToday } from "../useJakartaToday";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import { latestActiveAccount } from "../transactions/cash-records";
import ConfirmDialog from "../transactions/ConfirmDialog";
import { BalanceChanges } from "../transactions/TransactionForm";
import type { BalanceImpact } from "../transactions/cash-records";
import {
  allocatePayments,
  type InstallmentRow,
  type Liability,
  type PaymentRow,
} from "./liabilities";
import {
  createPayment,
  PaymentInputError,
  previewPayment,
  updatePayment,
  type PaymentDraft,
  type RepaymentTransaction,
} from "./payments";

const integerFormat = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

export type PaymentFormMode =
  | { type: "create"; settlement: boolean }
  | {
      type: "edit";
      payment: PaymentRow;
      transaction: RepaymentTransaction;
    };

function initialDraft(
  profile: Profile,
  liability: Liability,
  installments: readonly InstallmentRow[],
  payments: readonly PaymentRow[],
  mode: PaymentFormMode,
): PaymentDraft {
  if (mode.type === "edit") {
    return {
      amount: integerFormat.format(mode.transaction.amount),
      accountId: mode.transaction.accountId,
      date: mode.transaction.date,
      notes: mode.transaction.notes ?? "",
    };
  }
  const result = allocatePayments(
    liability,
    installments,
    payments,
    profile.transactions,
  );
  const suggestion = mode.settlement
    ? result.remaining
    : (result.perInstallment.find((item) => item.status !== "settled")
        ?.remaining ?? result.remaining);
  return {
    amount: suggestion > 0 ? integerFormat.format(suggestion) : "",
    accountId: latestActiveAccount(profile.accounts, profile.transactions),
    date: todayInJakarta(new Date()),
    notes: "",
  };
}

export function PaymentForm({
  profile,
  liability,
  mode,
  returnTo,
}: {
  profile: Profile;
  liability: Liability;
  mode: PaymentFormMode;
  returnTo: string;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const fieldId = useId();
  const [initial] = useState(() =>
    initialDraft(
      profile,
      liability,
      profile.installments,
      profile.payments,
      mode,
    ),
  );
  const [draft, setDraft] = useState(initial);
  // Capture the transaction revision seen when the edit form opened.
  // `editing` is derived from the live profile prop, so using it at commit
  // time would let a stale draft overwrite a payment saved in another tab.
  const [initialRevision] = useState(() =>
    mode.type === "edit" ? mode.transaction.revision : undefined,
  );
  const [issues, setIssues] = useState<{
    text: string;
    field?: keyof PaymentDraft;
    stale?: boolean;
  }>();
  const [approved, setApproved] = useState<BalanceImpact[]>();
  const [expectedRemaining, setExpectedRemaining] = useState<number>();
  const [pending, setPending] = useState(false);
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const allowExit = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const amountField = useRef<HTMLInputElement>(null);
  const { attachForm, consumeSelectionBefore } = useBeforeInputSelection(form);
  const scheduleCaretRestore = useCaretRestore(form, draft);
  const today = useJakartaToday();
  const dirty = draft !== initial;
  const blocker = useBlocker(
    () => !allowExit.current && (dirty || saving.current),
  );
  const settlement = mode.type === "create" && mode.settlement;
  const editing = mode.type === "edit" ? mode : undefined;

  useBeforeUnload((event) => {
    if (!allowExit.current && (dirty || saving.current)) event.preventDefault();
  });

  useEffect(() => {
    if (hideAmounts) return;
    const frame = requestAnimationFrame(() => {
      // A pending frame must not steal focus from a field the user already
      // moved to after this form opened.
      const active = document.activeElement;
      if (active instanceof Node && form.current?.contains(active)) return;
      amountField.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [hideAmounts]);

  useLayoutEffect(() => {
    const field = issues?.field;
    if (!field) return;
    const control = form.current?.elements.namedItem(field);
    if (control instanceof HTMLElement) control.focus();
  }, [issues]);

  function change<K extends keyof PaymentDraft>(
    field: K,
    value: PaymentDraft[K],
  ) {
    operation.current = null;
    setIssues(undefined);
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function amountChange(event: ChangeEvent<HTMLInputElement>) {
    const control = event.currentTarget;
    const { value, selectionStart } = control;
    const native = event.nativeEvent;
    const next = formatRupiahInput({
      previous: draft.amount,
      raw: value,
      caret: selectionStart ?? value.length,
      inputType: native instanceof InputEvent ? native.inputType : undefined,
      data: native instanceof InputEvent ? native.data : null,
      selectionBefore: consumeSelectionBefore(control),
    });
    scheduleCaretRestore("amount", next.text, next.caret);
    change("amount", next.text);
  }

  function getPreview() {
    return previewPayment(
      profile.accounts,
      profile.transactions,
      liability,
      profile.installments,
      profile.payments,
      today,
      draft,
      editing
        ? {
            before: editing.transaction,
            excludeTransactionId: editing.transaction.id,
          }
        : undefined,
    );
  }

  async function save(confirmation?: BalanceImpact[]) {
    if (saving.current || hideAmounts) return;
    setIssues(undefined);
    try {
      const needsConfirmation = settlement || Boolean(editing);
      if (needsConfirmation && !confirmation) {
        const preview = getPreview();
        setApproved(preview.impacts);
        if (settlement) setExpectedRemaining(preview.before.remaining);
        return;
      }
      saving.current = true;
      setPending(true);
      operation.current ??= crypto.randomUUID();
      const commitToday = todayInJakarta(new Date());
      if (editing) {
        await updatePayment(
          repo,
          operation.current,
          editing.payment.id,
          initialRevision ?? editing.transaction.revision,
          draft,
          confirmation ?? [],
          commitToday,
        );
      } else {
        const preview = getPreview();
        await createPayment(
          repo,
          operation.current,
          liability.id,
          liability.revision,
          draft,
          settlement
            ? (expectedRemaining ?? preview.before.remaining)
            : undefined,
          settlement ? (confirmation ?? preview.impacts) : undefined,
          commitToday,
        );
      }
      allowExit.current = true;
      if (blocker.state === "blocked") blocker.reset();
      void navigate(returnTo, {
        replace: true,
        state: {
          notice: editing ? "Pembayaran diperbarui." : "Pembayaran tersimpan.",
        },
      });
    } catch (failure) {
      setApproved(undefined);
      setExpectedRemaining(undefined);
      const error = asStorageError(failure);
      const field =
        failure instanceof PaymentInputError ? failure.field : undefined;
      if (
        settlement &&
        field === "amount" &&
        (error.message ===
          "Sisa tagihan berubah sejak pratinjau. Tinjau kembali sebelum membayar." ||
          error.message ===
            "Pelunasan harus sama dengan seluruh sisa tagihan." ||
          error.message === "Nominal pembayaran melebihi sisa kewajiban.")
      ) {
        // Reload the latest remaining into the locked settlement amount.
        // The old confirmation was cancelled above, so the refreshed amount
        // must be reviewed again before it can be settled.
        const latestRemaining = allocatePayments(
          liability,
          profile.installments,
          profile.payments,
          profile.transactions,
        ).remaining;
        if (latestRemaining > 0) {
          operation.current = null;
          setDraft((current) => ({
            ...current,
            amount: integerFormat.format(latestRemaining),
          }));
        }
      }
      setIssues({ text: error.message, field, stale: error.code === "stale" });
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  const activeAccounts = profile.accounts.filter(
    ({ archivedAt }) => archivedAt === null,
  );
  const selectedAccount = activeAccounts.find(
    ({ id }) => id === draft.accountId,
  );

  let preview: ReturnType<typeof previewPayment> | undefined;
  if (!hideAmounts) {
    try {
      preview = getPreview();
    } catch {
      // Invalid drafts are explained next to their field when submitted.
    }
  }

  function metadata(field: keyof PaymentDraft) {
    return {
      id: `${fieldId}-${field}`,
      name: field,
      "aria-invalid": issues?.field === field || undefined,
      "aria-describedby":
        issues?.field === field ? `${fieldId}-error` : undefined,
    };
  }

  function fieldError(field: keyof PaymentDraft) {
    return (
      issues?.field === field && (
        <span id={`${fieldId}-error`} className="field-error" role="alert">
          {issues.text}
        </span>
      )
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save();
  }

  const title = editing
    ? "Ubah pembayaran"
    : settlement
      ? "Lunasi tagihan"
      : "Bayar tagihan";

  return (
    <section
      className="panel cash-editor"
      aria-label={`Form ${title.toLowerCase()}`}
    >
      {hideAmounts ? (
        <p>
          Tampilkan nominal melalui tombol privasi sebelum mengisi atau mengubah
          pembayaran.
        </p>
      ) : (
        <form
          ref={attachForm}
          className="cash-form"
          onSubmit={submit}
          noValidate
        >
          <fieldset disabled={pending} className="cash-fields">
            <div className="account-field">
              <label htmlFor={`${fieldId}-amount`}>Nominal pembayaran</label>
              <div className="cash-amount">
                <span aria-hidden="true">Rp</span>
                <input
                  {...metadata("amount")}
                  ref={amountField}
                  className="control"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  value={draft.amount}
                  disabled={settlement}
                  data-money-input=""
                  onChange={amountChange}
                />
              </div>
              {fieldError("amount")}
            </div>
            <div className="account-field">
              <label htmlFor={`${fieldId}-accountId`}>
                Rekening pembayaran
              </label>
              <select
                {...metadata("accountId")}
                className="control"
                value={draft.accountId}
                onChange={(e) => change("accountId", e.target.value)}
                required
              >
                <option value="">Pilih rekening</option>
                {activeAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
              {fieldError("accountId")}
            </div>
            <div className="account-field">
              <label htmlFor={`${fieldId}-date`}>Tanggal pembayaran</label>
              <input
                {...metadata("date")}
                className="control"
                type="date"
                min={[liability.recordedDate, selectedAccount?.openingDate]
                  .filter((date) => date !== undefined)
                  .sort()
                  .at(-1)}
                max={today}
                value={draft.date}
                onChange={(e) => change("date", e.target.value)}
                required
              />
              {fieldError("date")}
            </div>
            <details open={initial.notes ? true : undefined}>
              <summary className="account-summary">Catatan opsional</summary>
              <div className="account-field">
                <label htmlFor={`${fieldId}-notes`}>Catatan</label>
                <textarea
                  {...metadata("notes")}
                  className="control"
                  rows={3}
                  value={draft.notes}
                  onChange={(e) => change("notes", e.target.value)}
                />
              </div>
            </details>
          </fieldset>
          {preview && (
            <div className="account-preview">
              <h3>Pratinjau</h3>
              <dl className="cash-impacts" aria-label="Ringkasan pembayaran">
                <div>
                  <dt>Nominal dibayar</dt>
                  <dd>
                    <Nominal value={preview.parsed.amount} />
                  </dd>
                </div>
                <div>
                  <dt>Sisa sebelum pembayaran</dt>
                  <dd>
                    <Nominal value={preview.before.remaining} />
                  </dd>
                </div>
                <div>
                  <dt>Sisa setelah pembayaran</dt>
                  <dd>
                    <Nominal value={preview.after.remaining} />
                  </dd>
                </div>
                <div>
                  <dt>Progres setelah pembayaran</dt>
                  <dd>
                    {preview.after.settledCount}/{preview.after.progressTotal}{" "}
                    lunas
                  </dd>
                </div>
              </dl>
              <BalanceChanges impacts={preview.impacts} profile={profile} />
              {preview.after.perInstallment.some(
                (item, index) =>
                  item.remaining !==
                  preview.before.perInstallment[index]?.remaining,
              ) && (
                <>
                  <h4>Alokasi cicilan</h4>
                  <ol className="cash-ledger">
                    {preview.after.perInstallment
                      .filter(
                        (item, index) =>
                          item.remaining !==
                          preview.before.perInstallment[index]?.remaining,
                      )
                      .map((item) => (
                        <li key={item.row.id} className="cash-row">
                          <span>
                            <strong>Cicilan ke-{item.row.sequence}</strong>
                            <small>
                              Sisa <Nominal value={item.remaining} />
                            </small>
                          </span>
                          <Nominal value={item.paid} />
                        </li>
                      ))}
                  </ol>
                </>
              )}
            </div>
          )}
          {issues && !issues.field && (
            <p className="field-error" role="alert">
              {issues.text}
            </p>
          )}
          {issues?.stale && (
            <button
              className="control mt-2"
              type="button"
              onClick={() => window.location.reload()}
            >
              Muat ulang pembayaran
            </button>
          )}
          <div className="account-actions">
            <button className="primary-action" type="submit" disabled={pending}>
              {pending
                ? "Menyimpan…"
                : editing
                  ? "Tinjau perubahan"
                  : settlement
                    ? "Tinjau pelunasan"
                    : "Simpan pembayaran"}
            </button>
            {pending ? (
              <span role="status">Menunggu penyimpanan</span>
            ) : (
              <Link className="text-link" to={returnTo}>
                Kembali
              </Link>
            )}
          </div>
        </form>
      )}
      {approved && !hideAmounts && preview && (
        <ConfirmDialog
          title={
            editing ? "Konfirmasi perubahan pembayaran" : "Konfirmasi pelunasan"
          }
          action={editing ? "Simpan perubahan" : "Lunasi sekarang"}
          pending={pending}
          onCancel={() => {
            setApproved(undefined);
            setExpectedRemaining(undefined);
          }}
          onConfirm={() => void save(approved)}
        >
          <dl className="cash-impacts">
            <div>
              <dt>Sisa setelah pembayaran</dt>
              <dd>
                <Nominal value={preview.after.remaining} />
              </dd>
            </div>
            <div>
              <dt>Progres setelah pembayaran</dt>
              <dd>
                {preview.after.settledCount}/{preview.after.progressTotal} lunas
              </dd>
            </div>
          </dl>
          <BalanceChanges impacts={approved} profile={profile} />
        </ConfirmDialog>
      )}
      {blocker.state === "blocked" && !pending && (
        <ConfirmDialog
          title="Buang perubahan?"
          action="Buang perubahan"
          onCancel={blocker.reset}
          onConfirm={blocker.proceed}
        >
          <p>Isian yang belum disimpan akan hilang.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
