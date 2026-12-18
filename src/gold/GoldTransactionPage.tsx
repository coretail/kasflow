import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  Link,
  useBeforeUnload,
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import {
  goldTransactionAmount,
  formatGoldWeight,
  normalizeGoldBrand,
  parseGoldWeight,
} from "../domain/gold";
import {
  formatRupiahInput,
  parseRupiah,
  positiveRupiah,
} from "../domain/money";
import { safeReturnTo, setPendingNotice } from "../navigation";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import { usePreferences } from "../preferences/preferences";
import { latestActiveAccount } from "../transactions/cash-records";
import ConfirmDialog from "../transactions/ConfirmDialog";
import { useBeforeInputSelection } from "../useBeforeInputSelection";
import { useCaretRestore } from "../useCaretRestore";
import { useJakartaToday } from "../useJakartaToday";
import { GoldWeight } from "./holdings";
import GoldImpact from "./GoldImpact";
import { isGoldRow, type GoldRow } from "./gold-row";
import {
  commitGoldCorrection,
  previewGoldCorrection,
  type GoldCorrectionImpact,
} from "./corrections";
import {
  createGoldTransaction,
  goldBalances,
  GoldInputError,
  goldTransactionImpact,
  latestGoldTransactionPreview,
  previewGoldTransaction,
  type GoldTransactionDraft,
  type GoldTransactionImpact,
} from "./ledger";

type FormDraft = GoldTransactionDraft & { customBrand: string };
type Field = keyof FormDraft;
type TransactionPreview = ReturnType<typeof previewGoldTransaction>;

function TransactionImpact({ preview }: { preview: TransactionPreview }) {
  return (
    <dl className="cash-impacts">
      <div>
        <dt>Saldo kas rekening</dt>
        <dd>
          Sebelum <Nominal value={preview.cash.before} /> Setelah{" "}
          <Nominal value={preview.cash.after} />
        </dd>
      </div>
      <div>
        <dt>Saldo {preview.value.gold.brand}</dt>
        <dd>
          Sebelum{" "}
          <GoldWeight
            units={
              preview.beforeGold.byBrand.get(preview.value.gold.brand) ?? 0
            }
          />{" "}
          Setelah{" "}
          <GoldWeight
            units={preview.afterGold.byBrand.get(preview.value.gold.brand) ?? 0}
          />
        </dd>
      </div>
    </dl>
  );
}

function GoldTransactionForm({
  profile,
  kind,
  existing,
  base = "/emas",
  onReload,
}: {
  profile: Profile;
  kind: "gold_buy" | "gold_sell";
  existing?: GoldRow;
  base?: "/emas" | "/riwayat";
  onReload?: (row: GoldRow) => void;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const location = useLocation();
  const returnNotice =
    typeof location.state?.returnNotice === "string"
      ? location.state.returnNotice
      : undefined;
  const requestedReturnTo = safeReturnTo(location.state?.returnTo, "");
  const destination = existing
    ? `${base}/${existing.id}`
    : requestedReturnTo || "/emas";
  const fromHistory =
    location.state?.fromHistory === true &&
    (Boolean(existing) || requestedReturnTo !== "");
  const today = useJakartaToday();
  const existingAccount = existing
    ? profile.accounts.find((account) => account.id === existing.accountId)
    : undefined;
  const archivedExisting = Boolean(
    existing && existingAccount?.archivedAt !== null,
  );
  const [initial] = useState<FormDraft>(() => ({
    kind: existing?.kind ?? kind,
    brand:
      existing && !["ANTAM", "UBS", "Galeri 24"].includes(existing.gold.brand)
        ? "Lainnya"
        : (existing?.gold.brand ?? "ANTAM"),
    customBrand:
      existing && !["ANTAM", "UBS", "Galeri 24"].includes(existing.gold.brand)
        ? existing.gold.brand
        : "",
    weight: existing ? formatGoldWeight(existing.gold.weightUnits) : "",
    pricePerGram: existing
      ? new Intl.NumberFormat("id-ID").format(existing.gold.pricePerGram)
      : "",
    accountId:
      existing?.accountId ??
      latestActiveAccount(profile.accounts, profile.transactions),
    date: existing?.date ?? todayInJakarta(new Date()),
    notes: existing?.notes ?? "",
  }));
  const [draft, setDraft] = useState(initial);
  const [createId] = useState(() => crypto.randomUUID());
  const [issues, setIssues] = useState<{
    field?: Field;
    text: string;
    code?: string;
  }>();
  const [approved, setApproved] = useState<GoldCorrectionImpact>();
  const [changedCreate, setChangedCreate] = useState<TransactionPreview>();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reloadConfirm, setReloadConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const weight = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const operation = useRef<string | null>(null);
  const allowExit = useRef(false);
  const id = useId();
  const { attachForm, consumeSelectionBefore } = useBeforeInputSelection(form);
  const restoreCaret = useCaretRestore(form, draft);
  const dirty = draft !== initial;
  const blocker = useBlocker(
    () => !allowExit.current && (dirty || saving.current),
  );
  useBeforeUnload((event) => {
    if (!allowExit.current && (dirty || saving.current)) event.preventDefault();
  });

  useEffect(() => {
    if (hideAmounts || archivedExisting) return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === document.body || active?.getAttribute("id") === "konten")
        weight.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [hideAmounts, archivedExisting]);

  useLayoutEffect(() => {
    if (!issues?.field) return;
    const field =
      issues.field === "brand" && draft.brand === "Lainnya"
        ? "customBrand"
        : issues.field;
    const control = form.current?.elements.namedItem(field);
    if (control instanceof HTMLElement) control.focus();
  }, [issues, draft.brand]);

  function change<K extends Field>(field: K, value: FormDraft[K]) {
    operation.current = null;
    setIssues(undefined);
    setApproved(undefined);
    setChangedCreate(undefined);
    setReviewOpen(false);
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function leave(notice?: string) {
    allowExit.current = true;
    if (blocker.state === "blocked") blocker.reset();
    if (fromHistory) {
      if (notice) setPendingNotice(destination, notice);
      void navigate(-1);
      return;
    }
    void navigate(destination, {
      replace: true,
      state: notice
        ? { notice, returnNotice }
        : existing
          ? { returnNotice }
          : undefined,
    });
  }

  function goBack(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    if (fromHistory) {
      void navigate(-1);
      return;
    }
    void navigate(destination, {
      replace: true,
      state: existing ? { returnNotice } : undefined,
    });
  }

  const data: GoldTransactionDraft = {
    kind: draft.kind,
    brand: draft.brand === "Lainnya" ? draft.customBrand : draft.brand,
    weight: draft.weight,
    pricePerGram: draft.pricePerGram,
    accountId: draft.accountId,
    date: draft.date,
    notes: draft.notes,
  };
  let selectedBrand = "";
  try {
    selectedBrand = normalizeGoldBrand(data.brand);
  } catch {
    /* No selected custom brand yet. */
  }
  let available: number | null = null;
  try {
    available =
      goldBalances(profile.goldOpenings, profile.transactions).byBrand.get(
        selectedBrand,
      ) ?? 0;
  } catch {
    /* The transaction preview reports invalid ledger data. */
  }
  let total: number | null = null;
  try {
    total = goldTransactionAmount(
      parseGoldWeight(data.weight),
      positiveRupiah(parseRupiah(data.pricePerGram)),
    );
  } catch {
    /* Show no total until both values are valid. */
  }
  let preview: ReturnType<typeof previewGoldTransaction> | undefined;
  let correction: ReturnType<typeof previewGoldCorrection> | undefined;
  let previewFailure: unknown;
  if (draft.weight && draft.pricePerGram) {
    try {
      if (existing)
        correction = previewGoldCorrection(
          {
            openings: profile.goldOpenings,
            transactions: profile.transactions,
            accounts: profile.accounts,
            startDate: profile.settings!.startDate,
          },
          {
            target: "transaction",
            action: "update",
            id: existing.id,
            revision: existing.revision,
            draft: data,
          },
          today,
        );
      else
        preview = previewGoldTransaction(
          profile.goldOpenings,
          profile.transactions,
          profile.accounts,
          profile.settings!.startDate,
          today,
          data,
          { id: createId, createdAt: new Date().toISOString() },
        );
    } catch (error) {
      previewFailure = error;
    }
  }
  const deficit =
    previewFailure instanceof GoldInputError &&
    previewFailure.brand &&
    previewFailure.date
      ? previewFailure.message
      : "";
  const shownPreview = changedCreate ?? preview;

  async function save(
    confirmed?: GoldCorrectionImpact,
    createApproved?: GoldTransactionImpact,
  ) {
    if (saving.current || hideAmounts) return;
    setIssues(undefined);
    try {
      const now = todayInJakarta(new Date());
      if (existing && !confirmed) {
        const result = previewGoldCorrection(
          {
            openings: profile.goldOpenings,
            transactions: profile.transactions,
            accounts: profile.accounts,
            startDate: profile.settings!.startDate,
          },
          {
            target: "transaction",
            action: "update",
            id: existing.id,
            revision: existing.revision,
            draft: data,
          },
          now,
        );
        setApproved(result.impact);
        return;
      }
      if (!existing && changedCreate && !createApproved) {
        setReviewOpen(true);
        return;
      }
      let impact = createApproved;
      if (!existing && !impact) {
        const visible =
          preview ??
          previewGoldTransaction(
            profile.goldOpenings,
            profile.transactions,
            profile.accounts,
            profile.settings!.startDate,
            now,
            data,
            { id: createId, createdAt: new Date().toISOString() },
          );
        impact = goldTransactionImpact(visible);
      }
      saving.current = true;
      setPending(true);
      operation.current ??= crypto.randomUUID();
      if (existing && confirmed)
        await commitGoldCorrection(
          repo,
          operation.current,
          {
            target: "transaction",
            action: "update",
            id: existing.id,
            revision: existing.revision,
            draft: data,
          },
          confirmed,
          now,
        );
      else if (impact)
        await createGoldTransaction(repo, operation.current, data, now, {
          id: createId,
          approved: impact,
        });
      leave("Transaksi emas tersimpan.");
    } catch (failure) {
      const error = asStorageError(failure);
      setApproved(undefined);
      if (!existing && error.code === "balance-changed") {
        try {
          const latest = await latestGoldTransactionPreview(
            repo,
            data,
            todayInJakarta(new Date()),
            { id: createId, createdAt: new Date().toISOString() },
          );
          setChangedCreate(latest);
          setReviewOpen(true);
          setIssues({ text: error.message, code: error.code });
        } catch (refreshFailure) {
          const refreshError = asStorageError(refreshFailure);
          setChangedCreate(undefined);
          setReviewOpen(false);
          setIssues({
            text: refreshError.message,
            code: refreshError.code,
            field:
              refreshFailure instanceof GoldInputError
                ? (refreshFailure.field as Field)
                : undefined,
          });
        }
        return;
      }
      if (!existing) setReviewOpen(false);
      setIssues({
        text: error.message,
        code: error.code,
        field:
          failure instanceof GoldInputError
            ? (failure.field as Field)
            : undefined,
      });
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  function fieldError(field: Field) {
    return issues?.field === field ? (
      <span id={`${id}-${field}-error`} className="field-error" role="alert">
        {issues.text}
      </span>
    ) : null;
  }
  function meta(field: Field) {
    return {
      name: field,
      "aria-invalid": issues?.field === field || undefined,
      "aria-describedby":
        issues?.field === field ? `${id}-${field}-error` : undefined,
    };
  }

  const activeAccounts = profile.accounts.filter(
    (account) => account.archivedAt === null,
  );
  const selectedAccount = profile.accounts.find(
    (account) => account.id === draft.accountId,
  );
  const archivedSelected =
    !existing &&
    Boolean(draft.accountId) &&
    (selectedAccount === undefined || selectedAccount.archivedAt !== null);
  if (!activeAccounts.length && !existing)
    return (
      <section className="panel cash-editor">
        <p>Tambahkan rekening aktif sebelum mencatat transaksi emas.</p>
        <Link className="text-link" to="/pengaturan">
          Buka Pengaturan
        </Link>
      </section>
    );
  return (
    <section className="panel cash-editor" aria-label="Form transaksi emas">
      {archivedExisting && (
        <p role="alert" className="field-error">
          Rekening transaksi ini sudah diarsipkan. Transaksi emas tidak dapat
          diubah atau dihapus. Riwayat transaksi tetap dapat dibaca.
        </p>
      )}
      {archivedSelected && (
        <p role="alert" className="field-error">
          Rekening yang dipilih sudah diarsipkan. Pilih rekening aktif lain
          sebelum menyimpan.
        </p>
      )}
      {hideAmounts ? (
        <>
          <p>Tampilkan nominal untuk mengisi transaksi emas.</p>
          <Link
            className="text-link"
            to={destination}
            state={existing ? { returnNotice } : undefined}
            onClick={goBack}
          >
            Kembali ke emas
          </Link>
        </>
      ) : (
        <form
          ref={attachForm}
          className="cash-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          noValidate
        >
          <fieldset
            className="cash-fields"
            disabled={pending || archivedExisting}
          >
            <div className="account-field">
              <label htmlFor={`${id}-kind`}>Aksi</label>
              <select
                id={`${id}-kind`}
                className="control"
                value={draft.kind}
                onChange={(event) =>
                  change("kind", event.target.value as FormDraft["kind"])
                }
              >
                <option value="gold_buy">Beli emas</option>
                <option value="gold_sell">Jual emas</option>
              </select>
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-brand`}>Merek</label>
              <select
                id={`${id}-brand`}
                className="control"
                {...meta("brand")}
                value={draft.brand}
                onChange={(event) => change("brand", event.target.value)}
              >
                <option>ANTAM</option>
                <option>UBS</option>
                <option>Galeri 24</option>
                <option>Lainnya</option>
              </select>
              {draft.brand === "Lainnya" && (
                <>
                  <label htmlFor={`${id}-custom`}>Nama merek</label>
                  <input
                    id={`${id}-custom`}
                    name="customBrand"
                    className="control"
                    autoComplete="off"
                    value={draft.customBrand}
                    aria-invalid={issues?.field === "brand" || undefined}
                    aria-describedby={
                      issues?.field === "brand"
                        ? `${id}-brand-error`
                        : undefined
                    }
                    onChange={(event) =>
                      change("customBrand", event.target.value)
                    }
                  />
                </>
              )}
              {fieldError("brand")}
            </div>
            {draft.kind === "gold_sell" && selectedBrand && (
              <p>
                Saldo {selectedBrand} saat ini:{" "}
                {available === null ? (
                  "Belum tersedia"
                ) : (
                  <GoldWeight units={available} />
                )}
              </p>
            )}
            <div className="account-field">
              <label htmlFor={`${id}-weight`}>Berat (gram)</label>
              <input
                id={`${id}-weight`}
                {...meta("weight")}
                ref={weight}
                className="control"
                inputMode="decimal"
                autoComplete="off"
                value={draft.weight}
                onChange={(event) => change("weight", event.target.value)}
              />
              {fieldError("weight")}
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-price`}>
                Harga saat transaksi (Rp/gram)
              </label>
              <small>Masukkan harga efektif per gram, termasuk biaya.</small>
              <input
                id={`${id}-price`}
                {...meta("pricePerGram")}
                className="control"
                inputMode="numeric"
                autoComplete="off"
                data-money-input=""
                value={draft.pricePerGram}
                onChange={(event) => {
                  const input = event.currentTarget;
                  const native = event.nativeEvent;
                  const next = formatRupiahInput({
                    previous: draft.pricePerGram,
                    raw: input.value,
                    caret: input.selectionStart ?? input.value.length,
                    inputType:
                      native instanceof InputEvent
                        ? native.inputType
                        : undefined,
                    data: native instanceof InputEvent ? native.data : null,
                    selectionBefore: consumeSelectionBefore(input),
                  });
                  restoreCaret("pricePerGram", next.text, next.caret);
                  change("pricePerGram", next.text);
                }}
              />
              {fieldError("pricePerGram")}
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-account`}>Rekening</label>
              <select
                id={`${id}-account`}
                {...meta("accountId")}
                className="control"
                value={draft.accountId}
                onChange={(event) => change("accountId", event.target.value)}
              >
                <option value="">Pilih rekening</option>
                {selectedAccount && selectedAccount.archivedAt !== null && (
                  <option value={selectedAccount.id} disabled>
                    {selectedAccount.name} (arsip)
                  </option>
                )}
                {activeAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
              {fieldError("accountId")}
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-date`}>Tanggal</label>
              <input
                id={`${id}-date`}
                {...meta("date")}
                className="control"
                type="date"
                min={profile.settings!.startDate}
                max={today}
                value={draft.date}
                onChange={(event) => change("date", event.target.value)}
              />
              {fieldError("date")}
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-notes`}>Catatan (opsional)</label>
              <textarea
                id={`${id}-notes`}
                className="control"
                rows={2}
                value={draft.notes}
                onChange={(event) => change("notes", event.target.value)}
              />
            </div>
          </fieldset>
          <section
            className="account-preview"
            aria-label="Pratinjau transaksi emas"
          >
            <p>
              {draft.kind === "gold_buy" ? "Total debit" : "Total kredit"}{" "}
              <Nominal value={total} />
            </p>
            {changedCreate && (
              <p role="status">Pratinjau terbaru dari data tersimpan.</p>
            )}
            {shownPreview && <TransactionImpact preview={shownPreview} />}
            {correction && (
              <GoldImpact impact={correction.impact} profile={profile} />
            )}
            {shownPreview?.cash.negative && (
              <p>Saldo kas rekening akan negatif. Anda tetap bisa menyimpan.</p>
            )}
            {deficit && issues?.field !== "weight" && (
              <p role="status">{deficit}</p>
            )}
          </section>
          {issues && !issues.field && (
            <p role="alert" className="field-error">
              {issues.text} Isian Anda tetap tersedia.
            </p>
          )}
          {existing && issues?.code === "stale" && (
            <button
              type="button"
              className="control"
              onClick={() => setReloadConfirm(true)}
            >
              Muat ulang transaksi
            </button>
          )}
          <div className="account-actions">
            <button
              className="primary-action"
              type="submit"
              disabled={pending || archivedExisting}
            >
              {pending
                ? "Menyimpan…"
                : existing
                  ? "Tinjau perubahan"
                  : draft.kind === "gold_buy"
                    ? "Simpan pembelian"
                    : "Simpan penjualan"}
            </button>
            <Link
              className="text-link"
              to={destination}
              state={existing ? { returnNotice } : undefined}
              onClick={goBack}
            >
              Kembali
            </Link>
          </div>
        </form>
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
      {approved && !hideAmounts && (
        <ConfirmDialog
          title="Konfirmasi perubahan transaksi emas"
          action="Simpan perubahan"
          pending={pending}
          onCancel={() => setApproved(undefined)}
          onConfirm={() => void save(approved)}
        >
          <GoldImpact impact={approved} profile={profile} />
        </ConfirmDialog>
      )}
      {reviewOpen && changedCreate && !hideAmounts && (
        <ConfirmDialog
          title="Saldo berubah sejak pratinjau"
          action="Simpan dengan dampak terbaru"
          pending={pending}
          onCancel={() => setReviewOpen(false)}
          onConfirm={() =>
            void save(undefined, goldTransactionImpact(changedCreate))
          }
        >
          <TransactionImpact preview={changedCreate} />
          {changedCreate.cash.negative && (
            <p>Saldo kas rekening akan negatif. Anda tetap bisa menyimpan.</p>
          )}
        </ConfirmDialog>
      )}
      {reloadConfirm && !hideAmounts && existing && (
        <ConfirmDialog
          title="Muat ulang transaksi emas?"
          action="Muat ulang"
          pending={pending}
          onCancel={() => setReloadConfirm(false)}
          onConfirm={() => {
            if (saving.current) return;
            saving.current = true;
            setPending(true);
            void repo
              .get("transactions", existing.id)
              .then((row) => {
                if (row && isGoldRow(row) && onReload) onReload(row);
                else {
                  setReloadConfirm(false);
                  setIssues({
                    text: "Transaksi sudah dihapus di tab lain.",
                    code: "deleted",
                  });
                }
              })
              .catch((error: unknown) => {
                setReloadConfirm(false);
                setIssues({ text: asStorageError(error).message });
              })
              .finally(() => {
                saving.current = false;
                setPending(false);
              });
          }}
        >
          <p>Isian yang belum disimpan akan diganti dengan data terbaru.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function GoldEditController({
  profile,
  id,
  base,
  initialRow,
}: {
  profile: Profile;
  id: string;
  base: "/emas" | "/riwayat";
  initialRow?: GoldRow;
}) {
  const [original, setOriginal] = useState(
    () =>
      initialRow ??
      profile.transactions.find(
        (row): row is GoldRow => row.id === id && isGoldRow(row),
      ),
  );
  if (!original)
    return (
      <section className="panel cash-editor">
        <p>Transaksi emas tidak ditemukan.</p>
        <Link className="text-link" to={base}>
          Kembali
        </Link>
      </section>
    );
  return (
    <GoldTransactionForm
      key={`${original.id}:${original.revision}`}
      profile={profile}
      kind={original.kind}
      existing={original}
      base={base}
      onReload={setOriginal}
    />
  );
}

export function GoldTransactionEditPage({
  base,
  showTitle = true,
  initialRow,
}: {
  base: "/emas" | "/riwayat";
  showTitle?: boolean;
  initialRow?: GoldRow;
}) {
  const { state } = useProfile();
  const { id } = useParams();
  return (
    <>
      {showTitle && <PageTitle title="Ubah transaksi emas" />}
      {state.status === "ready" && id && state.profile.settings && (
        <GoldEditController
          profile={state.profile}
          id={id}
          base={base}
          initialRow={initialRow}
        />
      )}
    </>
  );
}

export default function GoldTransactionPage() {
  const { state } = useProfile();
  const [search] = useSearchParams();
  const location = useLocation();
  const kind = search.get("aksi") === "jual" ? "gold_sell" : "gold_buy";
  return (
    <>
      <PageTitle title="Catat transaksi emas" />
      {state.status === "loading" ? (
        <p role="status">Memuat profil…</p>
      ) : state.status === "error" ? (
        <p>Profil belum dapat dimuat. Gunakan Coba lagi di atas.</p>
      ) : !state.profile.settings ? (
        <section className="panel cash-editor">
          <p>Siapkan rekening sebelum mencatat transaksi emas.</p>
          <Link className="text-link" to="/mulai">
            Mulai mencatat
          </Link>
        </section>
      ) : (
        <GoldTransactionForm
          key={`${kind}:${location.key}`}
          profile={state.profile}
          kind={kind}
        />
      )}
    </>
  );
}
