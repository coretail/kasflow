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
import { historyDate } from "../history/history";
import { useBeforeInputSelection } from "../useBeforeInputSelection";
import { useCaretRestore } from "../useCaretRestore";
import { useJakartaToday } from "../useJakartaToday";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import ConfirmDialog from "../transactions/ConfirmDialog";
import { BalanceChanges } from "../transactions/TransactionForm";
import type { BalanceImpact } from "../transactions/cash-records";
import {
  createLiability,
  LiabilityInputError,
  previewLiability,
  updateLiability,
  type Liability,
  type LiabilityDraft,
  type LoanInTransaction,
  type InstallmentRow,
  type ParsedLiability,
} from "./liabilities";

const integerFormat = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

export interface ExistingLiability {
  liability: Liability;
  installments: readonly InstallmentRow[];
  loanIn?: LoanInTransaction;
  hasPayments: boolean;
}

function initialDraft(
  presetKind: LiabilityDraft["kind"],
  existing?: ExistingLiability,
): LiabilityDraft {
  if (existing) {
    const { liability, loanIn } = existing;
    return {
      kind: liability.kind,
      origin: liability.origin,
      party: liability.party,
      title: liability.title,
      recordedDate: liability.recordedDate,
      totalDue: integerFormat.format(liability.totalDue),
      received: loanIn ? integerFormat.format(loanIn.amount) : "",
      accountId: loanIn?.accountId ?? "",
      term: String(liability.term),
      firstDueDate: liability.firstDueDate ?? "",
      noDueDate: liability.firstDueDate === null,
    };
  }
  return {
    kind: presetKind,
    origin: "new",
    party: "",
    title: "",
    recordedDate: todayInJakarta(new Date()),
    totalDue: "",
    received: "",
    accountId: "",
    term: "1",
    firstDueDate: "",
    noDueDate: false,
  };
}

function SchedulePreview({
  parsed,
  impacts,
  profile,
}: {
  parsed: ParsedLiability;
  impacts: readonly BalanceImpact[];
  profile: Profile;
}) {
  return (
    <div className="account-preview">
      <h3>Pratinjau</h3>
      <dl className="cash-impacts" aria-label="Ringkasan kewajiban">
        <div>
          <dt>Total kewajiban</dt>
          <dd>
            <Nominal value={parsed.totalDue} />
          </dd>
        </div>
        {parsed.received !== null && (
          <div>
            <dt>Dana diterima</dt>
            <dd>
              <Nominal value={parsed.received} />
            </dd>
          </div>
        )}
        <div>
          <dt>Tenor</dt>
          <dd>{parsed.term} bulan</dd>
        </div>
        {parsed.received === null && (
          <div>
            <dt>Arus kas</dt>
            <dd>Tanpa arus kas</dd>
          </div>
        )}
      </dl>
      {impacts.length > 0 && (
        <BalanceChanges impacts={impacts} profile={profile} />
      )}
      <h4>Jadwal cicilan</h4>
      <ol className="cash-ledger">
        {parsed.schedule.map((item) => (
          <li key={item.sequence} className="cash-row">
            <span>
              <strong>Cicilan ke-{item.sequence}</strong>
              <small>
                {item.dueDate ? historyDate(item.dueDate) : "Tanpa tempo"}
              </small>
            </span>
            <Nominal value={item.amount} />
          </li>
        ))}
      </ol>
    </div>
  );
}

export function LiabilityForm({
  profile,
  presetKind = "debt",
  existing,
  returnTo,
}: {
  profile: Profile;
  presetKind?: LiabilityDraft["kind"];
  existing?: ExistingLiability;
  returnTo: string;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const fieldId = useId();
  const [initial] = useState(() => initialDraft(presetKind, existing));
  // Capture the revision seen when the form opened. `existing` is a live
  // prop, so using it at commit time would let a stale draft overwrite a
  // newer contract saved in another tab.
  const [initialRevision] = useState(() => existing?.liability.revision);
  const [draft, setDraft] = useState(initial);
  const [issues, setIssues] = useState<{
    text: string;
    field?: keyof LiabilityDraft;
    stale?: boolean;
  }>();
  const [approved, setApproved] = useState<BalanceImpact[]>();
  const [pending, setPending] = useState(false);
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const allowExit = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const totalField = useRef<HTMLInputElement>(null);
  const { attachForm, consumeSelectionBefore } = useBeforeInputSelection(form);
  const scheduleCaretRestore = useCaretRestore(form, draft);
  const today = useJakartaToday();
  const dirty = draft !== initial;
  const blocker = useBlocker(
    () => !allowExit.current && (dirty || saving.current),
  );
  const structureLocked = Boolean(existing?.hasPayments);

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
      totalField.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [hideAmounts]);

  useLayoutEffect(() => {
    const field = issues?.field;
    if (!field) return;
    const control = form.current?.elements.namedItem(field);
    if (control instanceof HTMLElement) control.focus();
  }, [issues]);

  function change<K extends keyof LiabilityDraft>(
    field: K,
    value: LiabilityDraft[K],
  ) {
    operation.current = null;
    setIssues(undefined);
    setDraft((current) => ({
      ...current,
      [field]: value,
      ...(field === "term" && value !== "1" ? { noDueDate: false } : {}),
      ...(field === "kind" && value !== "debt" ? { noDueDate: false } : {}),
    }));
  }

  function amountChange(
    field: "totalDue" | "received",
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const control = event.currentTarget;
    const { value, selectionStart } = control;
    const native = event.nativeEvent;
    const next = formatRupiahInput({
      previous: draft[field],
      raw: value,
      caret: selectionStart ?? value.length,
      inputType: native instanceof InputEvent ? native.inputType : undefined,
      data: native instanceof InputEvent ? native.data : null,
      selectionBefore: consumeSelectionBefore(control),
    });
    scheduleCaretRestore(field, next.text, next.caret);
    change(field, next.text);
  }

  function getPreview() {
    return previewLiability(
      profile.accounts,
      profile.transactions,
      today,
      draft,
      existing
        ? {
            liability: existing.liability,
            installments: existing.installments,
            loanIn: existing.loanIn,
          }
        : undefined,
    );
  }

  async function save(confirmation?: BalanceImpact[]) {
    if (saving.current || hideAmounts) return;
    setIssues(undefined);
    try {
      if (existing && !confirmation) {
        setApproved(getPreview().impacts);
        return;
      }
      saving.current = true;
      setPending(true);
      operation.current ??= crypto.randomUUID();
      const commitToday = todayInJakarta(new Date());
      if (existing) {
        await updateLiability(
          repo,
          operation.current,
          existing.liability.id,
          initialRevision ?? existing.liability.revision,
          draft,
          confirmation ?? [],
          commitToday,
        );
      } else {
        await createLiability(repo, operation.current, draft, commitToday);
      }
      allowExit.current = true;
      if (blocker.state === "blocked") blocker.reset();
      void navigate(returnTo, {
        replace: true,
        state: {
          notice: existing ? "Tagihan diperbarui." : "Tagihan tersimpan.",
          // A newly created bill lives on the active tab; returning to a
          // previously opened settled tab would hide it.
          ...(!existing ? { billsTab: "active" } : {}),
        },
      });
    } catch (failure) {
      setApproved(undefined);
      const error = asStorageError(failure);
      const field =
        failure instanceof LiabilityInputError ? failure.field : undefined;
      setIssues({ text: error.message, field, stale: error.code === "stale" });
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  const activeAccounts = profile.accounts.filter(
    ({ archivedAt }) => archivedAt === null,
  );
  const disbursement = draft.kind === "debt" && draft.origin === "new";
  const selectedAccount = disbursement
    ? (activeAccounts.find(({ id }) => id === draft.accountId) ??
      profile.accounts.find(({ id }) => id === draft.accountId))
    : undefined;

  let preview: ReturnType<typeof previewLiability> | undefined;
  if (!hideAmounts) {
    try {
      preview = getPreview();
    } catch {
      // Invalid drafts are explained next to their field when submitted.
    }
  }

  function metadata(field: keyof LiabilityDraft) {
    return {
      id: `${fieldId}-${field}`,
      name: field,
      "aria-invalid": issues?.field === field || undefined,
      "aria-describedby":
        issues?.field === field ? `${fieldId}-error` : undefined,
    };
  }

  function fieldError(field: keyof LiabilityDraft) {
    return (
      issues?.field === field && (
        <span id={`${fieldId}-error`} className="field-error" role="alert">
          {issues.text}
        </span>
      )
    );
  }

  if (!profile.settings)
    return (
      <section className="panel cash-editor">
        <p>Siapkan rekening pertama sebelum mencatat tagihan.</p>
        <Link className="text-link" to="/mulai">
          Mulai mencatat
        </Link>
      </section>
    );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save();
  }

  return (
    <section className="panel cash-editor" aria-label="Form tagihan">
      {hideAmounts ? (
        <p>
          Tampilkan nominal melalui tombol privasi sebelum mengisi atau mengubah
          tagihan.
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
              <label htmlFor={`${fieldId}-kind`}>Jenis kewajiban</label>
              <select
                {...metadata("kind")}
                className="control"
                value={draft.kind}
                disabled={structureLocked}
                onChange={(event) =>
                  change("kind", event.target.value as LiabilityDraft["kind"])
                }
              >
                <option value="debt">Utang</option>
                <option value="paylater">PayLater</option>
              </select>
              {fieldError("kind")}
            </div>
            <div className="account-field">
              <label htmlFor={`${fieldId}-origin`}>Status kewajiban</label>
              <select
                {...metadata("origin")}
                className="control"
                value={draft.origin}
                disabled={structureLocked}
                onChange={(event) =>
                  change(
                    "origin",
                    event.target.value as LiabilityDraft["origin"],
                  )
                }
              >
                <option value="new">Baru</option>
                <option value="existing">Sudah ada</option>
              </select>
              {fieldError("origin")}
              {draft.origin === "existing" && (
                <p>
                  Kewajiban yang sudah tercermin dalam saldo awal. Catat sisa
                  dan jadwal yang masih tersisa.
                </p>
              )}
            </div>
            <div className="account-field">
              <label htmlFor={`${fieldId}-party`}>
                Pihak / pemberi pinjaman
              </label>
              <input
                {...metadata("party")}
                className="control"
                value={draft.party}
                onChange={(e) => change("party", e.target.value)}
                required
              />
              {fieldError("party")}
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
            <div className="account-field">
              <label htmlFor={`${fieldId}-recordedDate`}>
                Tanggal pencatatan
              </label>
              <input
                {...metadata("recordedDate")}
                className="control"
                type="date"
                min={disbursement ? selectedAccount?.openingDate : undefined}
                max={today}
                value={draft.recordedDate}
                disabled={structureLocked}
                onChange={(e) => change("recordedDate", e.target.value)}
                required
              />
              {fieldError("recordedDate")}
            </div>
            <div className="account-field">
              <label htmlFor={`${fieldId}-totalDue`}>Total tagihan</label>
              <div className="cash-amount">
                <span aria-hidden="true">Rp</span>
                <input
                  {...metadata("totalDue")}
                  ref={totalField}
                  className="control"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  value={draft.totalDue}
                  disabled={structureLocked}
                  data-money-input=""
                  onChange={(event) => amountChange("totalDue", event)}
                />
              </div>
              {fieldError("totalDue")}
            </div>
            {disbursement && (
              <>
                <div className="account-field">
                  <label htmlFor={`${fieldId}-received`}>Dana diterima</label>
                  <div className="cash-amount">
                    <span aria-hidden="true">Rp</span>
                    <input
                      {...metadata("received")}
                      className="control"
                      inputMode="numeric"
                      autoComplete="off"
                      required
                      value={draft.received}
                      disabled={structureLocked}
                      data-money-input=""
                      onChange={(event) => amountChange("received", event)}
                    />
                  </div>
                  {fieldError("received")}
                </div>
                <div className="account-field">
                  <label htmlFor={`${fieldId}-accountId`}>
                    Rekening tujuan
                  </label>
                  <select
                    {...metadata("accountId")}
                    className="control"
                    value={draft.accountId}
                    disabled={structureLocked}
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
                  {activeAccounts.length === 0 && (
                    <Link className="text-link" to="/pengaturan">
                      Tambahkan rekening aktif
                    </Link>
                  )}
                </div>
              </>
            )}
            <div className="account-field">
              <label htmlFor={`${fieldId}-term`}>Tenor (bulan)</label>
              <input
                {...metadata("term")}
                className="control"
                inputMode="numeric"
                autoComplete="off"
                required
                value={draft.term}
                disabled={structureLocked}
                onChange={(e) => change("term", e.target.value)}
              />
              {fieldError("term")}
            </div>
            {draft.kind === "debt" && (
              <div className="account-field">
                <label>
                  <input
                    {...metadata("noDueDate")}
                    type="checkbox"
                    checked={draft.noDueDate}
                    disabled={structureLocked || draft.term.trim() !== "1"}
                    onChange={(e) => change("noDueDate", e.target.checked)}
                  />{" "}
                  Tanpa tanggal jatuh tempo (tenor 1 bulan)
                </label>
                {fieldError("noDueDate")}
              </div>
            )}
            {!draft.noDueDate && (
              <div className="account-field">
                <label htmlFor={`${fieldId}-firstDueDate`}>
                  Jatuh tempo pertama
                </label>
                <input
                  {...metadata("firstDueDate")}
                  className="control"
                  type="date"
                  value={draft.firstDueDate}
                  disabled={structureLocked}
                  onChange={(e) => change("firstDueDate", e.target.value)}
                  required
                />
                {fieldError("firstDueDate")}
              </div>
            )}
            {structureLocked && (
              <p>
                Tagihan ini sudah memiliki pembayaran. Hanya pihak dan judul
                yang dapat diubah; batalkan pembayaran terkait sebelum mengubah
                struktur.
              </p>
            )}
          </fieldset>
          {preview && (
            <SchedulePreview
              parsed={preview.parsed}
              impacts={preview.impacts}
              profile={profile}
            />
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
              Muat ulang tagihan
            </button>
          )}
          <div className="account-actions">
            <button className="primary-action" type="submit" disabled={pending}>
              {pending
                ? "Menyimpan…"
                : existing
                  ? "Tinjau perubahan"
                  : "Simpan tagihan"}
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
          title="Konfirmasi perubahan tagihan"
          action="Simpan perubahan"
          pending={pending}
          onCancel={() => setApproved(undefined)}
          onConfirm={() => void save(approved)}
        >
          {preview && (
            <SchedulePreview
              parsed={preview.parsed}
              impacts={preview.impacts}
              profile={profile}
            />
          )}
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
