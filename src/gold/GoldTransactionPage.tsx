import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Link,
  useBeforeUnload,
  useBlocker,
  useNavigate,
  useSearchParams,
} from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import {
  goldTransactionAmount,
  normalizeGoldBrand,
  parseGoldWeight,
} from "../domain/gold";
import {
  formatRupiahInput,
  parseRupiah,
  positiveRupiah,
} from "../domain/money";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import { usePreferences } from "../preferences/preferences";
import { latestActiveAccount } from "../transactions/cash-records";
import ConfirmDialog from "../transactions/ConfirmDialog";
import { useBeforeInputSelection } from "../useBeforeInputSelection";
import { useCaretRestore } from "../useCaretRestore";
import { useJakartaToday } from "../useJakartaToday";
import { GoldWeight } from "./holdings";
import {
  createGoldTransaction,
  goldBalances,
  GoldInputError,
  previewGoldTransaction,
  type GoldTransactionDraft,
} from "./ledger";

type FormDraft = GoldTransactionDraft & { customBrand: string };
type Field = keyof FormDraft;
const previewIdentity = {
  id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  createdAt: "9999-12-31T23:59:59.999Z",
};

function GoldTransactionForm({
  profile,
  kind,
}: {
  profile: Profile;
  kind: "gold_buy" | "gold_sell";
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const today = useJakartaToday();
  const [initial] = useState<FormDraft>(() => ({
    kind,
    brand: "ANTAM",
    customBrand: "",
    weight: "",
    pricePerGram: "",
    accountId: latestActiveAccount(profile.accounts, profile.transactions),
    date: todayInJakarta(new Date()),
    notes: "",
  }));
  const [draft, setDraft] = useState(initial);
  const [issues, setIssues] = useState<{ field?: Field; text: string }>();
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
    if (hideAmounts) return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === document.body || active?.getAttribute("id") === "konten")
        weight.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [hideAmounts]);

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
    setDraft((current) => ({ ...current, [field]: value }));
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
  let previewFailure: unknown;
  if (draft.weight && draft.pricePerGram) {
    try {
      preview = previewGoldTransaction(
        profile.goldOpenings,
        profile.transactions,
        profile.accounts,
        profile.settings!.startDate,
        today,
        data,
        previewIdentity,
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || hideAmounts) return;
    setIssues(undefined);
    saving.current = true;
    setPending(true);
    try {
      const now = todayInJakarta(new Date());
      previewGoldTransaction(
        profile.goldOpenings,
        profile.transactions,
        profile.accounts,
        profile.settings!.startDate,
        now,
        data,
        previewIdentity,
      );
      operation.current ??= crypto.randomUUID();
      await createGoldTransaction(repo, operation.current, data, now);
      allowExit.current = true;
      void navigate("/emas", {
        replace: true,
        state: { notice: "Transaksi emas tersimpan." },
      });
    } catch (failure) {
      const error = asStorageError(failure);
      setIssues({
        text: error.message,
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
  if (!activeAccounts.length)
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
      {hideAmounts ? (
        <>
          <p>Tampilkan nominal untuk mengisi transaksi emas.</p>
          <Link className="text-link" to="/emas">
            Kembali ke emas
          </Link>
        </>
      ) : (
        <form
          ref={attachForm}
          className="cash-form"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <fieldset className="cash-fields" disabled={pending}>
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
            {preview && (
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
                        preview.beforeGold.byBrand.get(
                          preview.value.gold.brand,
                        ) ?? 0
                      }
                    />{" "}
                    Setelah{" "}
                    <GoldWeight
                      units={
                        preview.afterGold.byBrand.get(
                          preview.value.gold.brand,
                        ) ?? 0
                      }
                    />
                  </dd>
                </div>
              </dl>
            )}
            {preview?.cash.negative && (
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
          <div className="account-actions">
            <button className="primary-action" type="submit" disabled={pending}>
              {pending
                ? "Menyimpan…"
                : draft.kind === "gold_buy"
                  ? "Simpan pembelian"
                  : "Simpan penjualan"}
            </button>
            <Link className="text-link" to="/emas">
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
    </section>
  );
}

export default function GoldTransactionPage() {
  const { state } = useProfile();
  const [search] = useSearchParams();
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
        <GoldTransactionForm profile={state.profile} kind={kind} />
      )}
    </>
  );
}
