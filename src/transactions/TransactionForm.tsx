import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  Link,
  useBeforeUnload,
  useBlocker,
  useLocation,
  useNavigate,
} from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import { formatRupiahInput } from "../domain/money";
import { safeReturnTo } from "../navigation";
import { useBeforeInputSelection } from "../useBeforeInputSelection";
import { useCaretRestore } from "../useCaretRestore";
import { useJakartaToday } from "../useJakartaToday";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import {
  CashInputError,
  cashImpact,
  commitCash,
  latestActiveAccount,
  transactionInput,
  transferAmounts,
  type BalanceImpact,
  type CashDraft,
  type EditableCash,
} from "./cash-records";
import ConfirmDialog from "./ConfirmDialog";

const integerFormat = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

export function BalanceChanges({
  impacts,
  profile,
}: {
  impacts: readonly BalanceImpact[];
  profile: Profile;
}) {
  return (
    <dl className="cash-impacts">
      {impacts.map(({ accountId, before, after }) => (
        <div key={accountId}>
          <dt>
            {profile.accounts.find(({ id }) => id === accountId)?.name ??
              "Rekening"}
          </dt>
          <dd>
            <span>Sebelum</span>
            <Nominal value={before} />
          </dd>
          <dd>
            <span>Sesudah</span>
            <Nominal value={after} />
          </dd>
          {after < 0 && (
            <dd className="field-error">Saldo setelah perubahan negatif.</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function initialDraft(profile: Profile, existing?: EditableCash): CashDraft {
  if (existing)
    return {
      ...existing,
      amount: integerFormat.format(existing.amount),
      categoryId: existing.categoryId ?? "",
      destinationId: existing.destinationId ?? "",
      fee:
        existing.kind === "transfer" ? integerFormat.format(existing.fee) : "",
      notes: existing.notes ?? "",
    };
  return {
    kind: "expense",
    amount: "",
    title: "",
    notes: "",
    date: todayInJakarta(new Date()),
    accountId: latestActiveAccount(profile.accounts, profile.transactions),
    categoryId: "",
  };
}

export function TransactionForm({
  profile,
  existing,
  returnTo,
}: {
  profile: Profile;
  existing?: EditableCash;
  returnTo: string;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const location = useLocation();
  const returnFromHistory =
    safeReturnTo(location.state?.returnTo, "") === returnTo &&
    typeof location.state?.returnTo === "string";
  const fieldId = useId();
  const [initial] = useState(() => initialDraft(profile, existing));
  const [draft, setDraft] = useState(initial);
  const [issues, setIssues] = useState<{
    text: string;
    field?: keyof CashDraft;
    stale?: boolean;
  }>();
  const [approved, setApproved] = useState<BalanceImpact[]>();
  const [pending, setPending] = useState(false);
  const [id] = useState(() => existing?.id ?? crypto.randomUUID());
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const allowExit = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const amountField = useRef<HTMLInputElement>(null);
  const { attachForm, consumeSelectionBefore } = useBeforeInputSelection(form);
  const scheduleCaretRestore = useCaretRestore(form, draft);
  // Reactive reference date for maxima and forecasts. The draft date itself
  // is user-owned state and is never overwritten when the day rolls over;
  // save() below still validates against the actual date at commit time.
  const today = useJakartaToday();
  const dirty = draft !== initial;
  const blocker = useBlocker(
    () => !allowExit.current && (dirty || saving.current),
  );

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

  // Focus the invalid field synchronously with the commit that renders
  // its error, instead of racing a later frame against subsequent renders.
  useLayoutEffect(() => {
    const field = issues?.field;
    if (!field) return;
    const control = form.current?.elements.namedItem(field);
    if (control instanceof HTMLElement) control.focus();
  }, [issues]);

  function change<K extends keyof CashDraft>(field: K, value: CashDraft[K]) {
    operation.current = null;
    setIssues(undefined);
    setDraft((current) => ({
      ...current,
      [field]: value,
      ...(field === "kind" ? { categoryId: "" } : {}),
      ...(field === "accountId" && value === current.destinationId
        ? { destinationId: "" }
        : {}),
    }));
  }

  function amountChange(
    field: "amount" | "fee",
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const control = event.currentTarget;
    const { value, selectionStart } = control;
    const native = event.nativeEvent;
    const next = formatRupiahInput({
      previous: draft[field] ?? "",
      raw: value,
      caret: selectionStart ?? value.length,
      inputType: native instanceof InputEvent ? native.inputType : undefined,
      data: native instanceof InputEvent ? native.data : null,
      selectionBefore: consumeSelectionBefore(control),
    });
    scheduleCaretRestore(field, next.text, next.caret);
    change(field, next.text);
  }

  function getImpact() {
    const value = transactionInput(
      id,
      draft,
      profile.accounts,
      profile.categories,
      today,
      existing,
    );
    return cashImpact(
      profile.accounts,
      profile.transactions,
      today,
      existing,
      value,
    );
  }

  async function save(confirmation?: BalanceImpact[]) {
    if (saving.current || hideAmounts) return;
    setIssues(undefined);
    try {
      if (existing && !confirmation) {
        setApproved(getImpact());
        return;
      }
      saving.current = true;
      setPending(true);
      operation.current ??= crypto.randomUUID();
      await commitCash(
        repo,
        operation.current,
        existing && confirmation
          ? {
              kind: "update",
              id,
              revision: existing.revision,
              draft,
              approved: confirmation,
            }
          : { kind: "create", id, draft },
        todayInJakarta(new Date()),
      );
      allowExit.current = true;
      if (blocker.state === "blocked") blocker.reset();
      void navigate(returnTo, {
        replace: true,
        state: {
          notice: existing ? "Transaksi diperbarui." : "Transaksi tersimpan.",
        },
      });
    } catch (failure) {
      setApproved(undefined);
      const error = asStorageError(failure);
      const field =
        failure instanceof CashInputError ? failure.field : undefined;
      setIssues({ text: error.message, field, stale: error.code === "stale" });
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  const activeAccounts = profile.accounts.filter(
    ({ archivedAt }) => archivedAt === null,
  );
  const availableCategories = profile.categories
    .filter(
      ({ kind, id, archivedAt }) =>
        kind === draft.kind &&
        (archivedAt === null || id === existing?.categoryId),
    )
    .toSorted((a, b) => a.name.localeCompare(b.name, "id"));
  const selectedAccount = activeAccounts.find(
    ({ id }) => id === draft.accountId,
  );
  const transfer = draft.kind === "transfer";
  const selectedDestination = transfer
    ? activeAccounts.find(({ id }) => id === draft.destinationId)
    : undefined;
  const minimumDate = [
    selectedAccount?.openingDate,
    selectedDestination?.openingDate,
  ]
    .filter((date) => date !== undefined)
    .sort()
    .at(-1);
  let breakdown: ReturnType<typeof transferAmounts> | undefined;
  if (transfer && !hideAmounts && draft.amount) {
    try {
      breakdown = transferAmounts(draft.amount, draft.fee);
    } catch {
      // Invalid values are reported next to their fields on submit.
    }
  }
  let forecast: BalanceImpact[] | undefined;
  if (
    !hideAmounts &&
    draft.amount &&
    (transfer ? draft.destinationId : draft.categoryId) &&
    draft.accountId &&
    draft.date
  ) {
    try {
      const value = transactionInput(
        id,
        { ...draft, title: draft.title.trim() || "Pratinjau" },
        profile.accounts,
        profile.categories,
        today,
        existing,
      );
      forecast = cashImpact(
        profile.accounts,
        profile.transactions,
        today,
        existing,
        value,
      );
    } catch {
      // Invalid drafts are explained next to their field when submitted.
    }
  }

  function metadata(field: keyof CashDraft) {
    return {
      id: `${fieldId}-${field}`,
      name: field,
      "aria-invalid": issues?.field === field || undefined,
      "aria-describedby":
        issues?.field === field ? `${fieldId}-error` : undefined,
    };
  }

  function fieldError(field: keyof CashDraft) {
    return (
      issues?.field === field && (
        <span id={`${fieldId}-error`} className="field-error" role="alert">
          {issues.text}
        </span>
      )
    );
  }

  if (!profile.settings || activeAccounts.length === 0)
    return (
      <section className="panel cash-editor">
        <p>
          {profile.settings
            ? "Tambahkan rekening aktif sebelum mencatat."
            : "Siapkan rekening pertama sebelum mencatat."}
        </p>
        <Link
          className="text-link"
          to={profile.settings ? "/pengaturan" : "/mulai"}
        >
          {profile.settings ? "Buka Pengaturan" : "Mulai mencatat"}
        </Link>
        {!existing && (
          <Link
            className="text-link"
            to="/emas/baru?aksi=beli"
            replace
            state={{ returnTo, fromHistory: returnFromHistory }}
          >
            Emas
          </Link>
        )}
      </section>
    );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save();
  }

  return (
    <section className="panel cash-editor" aria-label="Form transaksi">
      {hideAmounts ? (
        <>
          <p>
            Tampilkan nominal melalui tombol privasi sebelum mengisi atau
            mengubah transaksi.
          </p>
          {!existing && (
            <Link
              className="text-link"
              to="/emas/baru?aksi=beli"
              replace
              state={{ returnTo, fromHistory: returnFromHistory }}
            >
              Emas
            </Link>
          )}
        </>
      ) : (
        <form
          ref={attachForm}
          className="cash-form"
          onSubmit={submit}
          noValidate
        >
          <fieldset disabled={pending} className="cash-fields">
            <div className="account-field">
              <label htmlFor={`${fieldId}-kind`}>Jenis transaksi</label>
              <select
                {...metadata("kind")}
                className="control"
                value={draft.kind}
                disabled={existing?.kind === "transfer"}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "gold") {
                    void navigate("/emas/baru?aksi=beli", {
                      replace: true,
                      state: {
                        returnTo,
                        fromHistory: returnFromHistory,
                      },
                    });
                    return;
                  }
                  if (value === "debt" || value === "paylater") {
                    void navigate(
                      `/baru?jenis=${value === "debt" ? "utang" : "paylater"}`,
                      { replace: true },
                    );
                    return;
                  }
                  change("kind", value as CashDraft["kind"]);
                }}
              >
                {existing?.kind !== "transfer" && (
                  <>
                    <option value="expense">Pengeluaran</option>
                    <option value="income">Pemasukan</option>
                  </>
                )}
                {!existing && (
                  <>
                    <option value="debt">Utang</option>
                    <option value="paylater">PayLater</option>
                    <option value="gold">Emas</option>
                  </>
                )}
                {(!existing || existing.kind === "transfer") && (
                  <option value="transfer">Transfer</option>
                )}
              </select>
              {fieldError("kind")}
            </div>
            <div className="account-field">
              <label htmlFor={`${fieldId}-amount`}>Nominal</label>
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
                  data-money-input=""
                  onChange={(event) => amountChange("amount", event)}
                />
              </div>
              {fieldError("amount")}
            </div>
            <div className="account-field">
              <label htmlFor={`${fieldId}-title`}>Judul</label>
              <input
                {...metadata("title")}
                className="control"
                value={draft.title}
                onChange={(e) => change("title", e.target.value)}
                required
              />
              {fieldError("title")}
            </div>
            {!transfer && (
              <div className="account-field">
                <label htmlFor={`${fieldId}-categoryId`}>Kategori</label>
                <select
                  {...metadata("categoryId")}
                  className="control"
                  value={draft.categoryId}
                  onChange={(e) => change("categoryId", e.target.value)}
                  required
                >
                  <option value="">Pilih kategori</option>
                  {availableCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                      {category.archivedAt ? " (arsip)" : ""}
                    </option>
                  ))}
                </select>
                {fieldError("categoryId")}
                {availableCategories.length === 0 && (
                  <Link className="text-link" to="/pengaturan">
                    Kelola kategori
                  </Link>
                )}
              </div>
            )}
            <div className="account-field">
              <label htmlFor={`${fieldId}-accountId`}>
                {transfer ? "Rekening asal" : "Rekening"}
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
            {transfer && (
              <>
                <div className="account-field">
                  <label htmlFor={`${fieldId}-destinationId`}>
                    Rekening tujuan
                  </label>
                  <select
                    {...metadata("destinationId")}
                    className="control"
                    value={draft.destinationId ?? ""}
                    onChange={(event) =>
                      change("destinationId", event.target.value)
                    }
                    required
                  >
                    <option value="">Pilih rekening tujuan</option>
                    {activeAccounts
                      .filter(({ id }) => id !== draft.accountId)
                      .map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                  </select>
                  {fieldError("destinationId")}
                  {activeAccounts.length < 2 && (
                    <Link className="text-link" to="/pengaturan">
                      Tambahkan rekening tujuan
                    </Link>
                  )}
                </div>
                <div className="account-field">
                  <label htmlFor={`${fieldId}-fee`}>
                    Biaya transfer (opsional)
                  </label>
                  <div className="cash-amount">
                    <span aria-hidden="true">Rp</span>
                    <input
                      {...metadata("fee")}
                      className="control"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="0"
                      value={draft.fee ?? ""}
                      data-money-input=""
                      onChange={(event) => amountChange("fee", event)}
                    />
                  </div>
                  {fieldError("fee")}
                </div>
                {breakdown && (
                  <dl
                    className="account-preview cash-impacts"
                    aria-label="Ringkasan transfer"
                  >
                    <div>
                      <dt>Masuk ke rekening tujuan</dt>
                      <dd>
                        <Nominal value={breakdown.amount} />
                      </dd>
                    </div>
                    <div>
                      <dt>Biaya transfer</dt>
                      <dd>
                        <Nominal value={breakdown.fee} />
                      </dd>
                    </div>
                    <div>
                      <dt>Total debit rekening asal</dt>
                      <dd>
                        <Nominal value={breakdown.debit} />
                      </dd>
                    </div>
                  </dl>
                )}
              </>
            )}
            <div className="account-field">
              <label htmlFor={`${fieldId}-date`}>Tanggal</label>
              <input
                {...metadata("date")}
                className="control"
                type="date"
                min={minimumDate}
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
          {forecast?.some(({ after }) => after < 0) && (
            <div className="account-preview">
              <BalanceChanges impacts={forecast} profile={profile} />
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
              Muat ulang transaksi
            </button>
          )}
          <div className="account-actions">
            <button className="primary-action" type="submit" disabled={pending}>
              {pending
                ? "Menyimpan…"
                : existing
                  ? "Tinjau perubahan"
                  : "Simpan transaksi"}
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
      {approved && !hideAmounts && (
        <ConfirmDialog
          title="Konfirmasi perubahan transaksi"
          action="Simpan perubahan"
          pending={pending}
          onCancel={() => setApproved(undefined)}
          onConfirm={() => void save(approved)}
        >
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
