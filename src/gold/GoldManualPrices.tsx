import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useBeforeUnload, useBlocker } from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { formatRupiahInput } from "../domain/money";
import { historyDate } from "../history/history";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import ConfirmDialog from "../transactions/ConfirmDialog";
import { useBeforeInputSelection } from "../useBeforeInputSelection";
import { useCaretRestore } from "../useCaretRestore";
import { useCommitFocus } from "../useCommitFocus";
import { useJakartaToday } from "../useJakartaToday";
import { useGoldPrices } from "./gold-price-context";
import {
  createGoldManualPrice,
  deleteGoldManualPrice,
  updateGoldManualPrice,
  type GoldManualPrice,
  type GoldManualPriceDraft,
} from "./manual-prices";
import { GoldInputError } from "./ledger";
import {
  latestAutomaticPrices,
  resolveGoldPriceReferences,
} from "./price-reference";

const builtins = ["ANTAM", "UBS", "Galeri 24"];
const integerFormat = new Intl.NumberFormat("id-ID");
const priorityText = {
  "automatic-only":
    "Harga otomatis tersedia; belum ada harga manual tersimpan.",
  "manual-only": "Harga otomatis belum tersedia; acuan memakai harga manual.",
  "automatic-same-date": "Harga otomatis menang pada tanggal yang sama.",
  "automatic-newer": "Harga otomatis lebih baru dari harga manual tersimpan.",
  "manual-newer": "Harga manual lebih baru dari harga otomatis.",
} as const;

type Editor =
  | { kind: "add"; initialBrand?: string }
  | { kind: "edit"; price: GoldManualPrice };

function ManualPriceEditor({
  editor,
  today,
  customBrands,
  onCancel,
  onDone,
  onExisting,
}: {
  editor: Editor;
  today: string;
  customBrands: readonly string[];
  onCancel: () => void;
  onDone: () => void;
  onExisting: (price: GoldManualPrice) => void;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const price = editor.kind === "edit" ? editor.price : undefined;
  const [initial] = useState(() => {
    const brand =
      price?.brand ??
      (editor.kind === "add" ? editor.initialBrand : undefined) ??
      builtins[0] ??
      "ANTAM";
    const known = builtins.includes(brand) || customBrands.includes(brand);
    return {
      brand: known ? brand : "Lainnya",
      customBrand: known ? "" : brand,
      publishedDate: price?.publishedDate ?? today,
      buybackPerGram: price ? integerFormat.format(price.buybackPerGram) : "",
    };
  });
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<{
    message: string;
    field?: string;
    code?: string;
  }>();
  const [pending, setPending] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [reload, setReload] = useState(false);
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const allowExit = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const { attachForm, consumeSelectionBefore } =
    useBeforeInputSelection(formRef);
  const restoreCaret = useCaretRestore(formRef, draft);
  const requestFocus = useCommitFocus();
  const focusField = useRef<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const blocker = useBlocker(
    () => !allowExit.current && (dirty || saving.current),
  );
  const blockerRef = useRef(blocker);
  useBeforeUnload((event) => {
    if (!allowExit.current && (dirty || saving.current)) event.preventDefault();
  });

  useLayoutEffect(() => {
    blockerRef.current = blocker;
  }, [blocker]);

  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);

  function change(
    field: "brand" | "customBrand" | "publishedDate" | "buybackPerGram",
    value: string,
  ) {
    operation.current = null;
    setDraft((current) => ({ ...current, [field]: value }));
    setError(undefined);
  }

  function value(): GoldManualPriceDraft {
    return {
      brand: draft.brand === "Lainnya" ? draft.customBrand : draft.brand,
      publishedDate: draft.publishedDate,
      buybackPerGram: draft.buybackPerGram,
    };
  }

  function report(failure: unknown) {
    const err = asStorageError(failure);
    const field = failure instanceof GoldInputError ? failure.field : undefined;
    setError({ message: err.message, field, code: err.code });
    if (field) {
      focusField.current =
        field === "brand" && draft.brand === "Lainnya" ? "customBrand" : field;
    }
  }

  function restoreFocus() {
    const field = focusField.current;
    if (!field) return;
    focusField.current = null;
    requestFocus({ kind: "field", form: formRef, name: field });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || hideAmounts) return;
    setError(undefined);
    saving.current = true;
    setPending(true);
    operation.current ??= crypto.randomUUID();
    try {
      const data = value();
      if (price) {
        await updateGoldManualPrice(
          repo,
          operation.current,
          price,
          data,
          today,
        );
      } else {
        await createGoldManualPrice(repo, operation.current, data, today);
      }
      allowExit.current = true;
      const latestBlocker = blockerRef.current;
      if (latestBlocker.state === "blocked") latestBlocker.proceed();
      onDone();
    } catch (failure) {
      const latestBlocker = blockerRef.current;
      if (latestBlocker.state === "blocked") latestBlocker.reset();
      report(failure);
    } finally {
      saving.current = false;
      setPending(false);
      restoreFocus();
    }
  }

  const headingText = price
    ? `Ubah harga manual ${price.brand}`
    : "Isi harga manual";

  return (
    <section className="account-preview" aria-labelledby={`${id}-heading`}>
      <h3 ref={heading} tabIndex={-1} id={`${id}-heading`}>
        {headingText}
      </h3>
      {hideAmounts ? (
        <p>Tampilkan nominal untuk mengisi atau mengubah harga manual.</p>
      ) : (
        <form
          ref={attachForm}
          className="account-form"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <fieldset disabled={pending}>
            <div className="account-field">
              <label htmlFor={`${id}-brand`}>Merek</label>
              <select
                id={`${id}-brand`}
                name="brand"
                className="control"
                value={draft.brand}
                onChange={(event) => change("brand", event.target.value)}
                aria-invalid={error?.field === "brand" || undefined}
              >
                {[...builtins, ...customBrands].map((brand) => (
                  <option key={brand}>{brand}</option>
                ))}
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
                    onChange={(event) =>
                      change("customBrand", event.target.value)
                    }
                    aria-invalid={error?.field === "brand" || undefined}
                  />
                </>
              )}
              {error?.field === "brand" && (
                <span role="alert" className="field-error">
                  {error.message}
                </span>
              )}
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-date`}>Tanggal acuan</label>
              <input
                id={`${id}-date`}
                name="publishedDate"
                className="control"
                type="date"
                max={today}
                value={draft.publishedDate}
                onChange={(event) =>
                  change("publishedDate", event.target.value)
                }
                aria-invalid={error?.field === "publishedDate" || undefined}
              />
              {error?.field === "publishedDate" && (
                <span role="alert" className="field-error">
                  {error.message}
                </span>
              )}
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-buyback`}>Buyback (Rp/gram)</label>
              <small>Tanggal publikasi acuan manual, maksimal hari ini.</small>
              <input
                id={`${id}-buyback`}
                name="buybackPerGram"
                className="control"
                inputMode="numeric"
                autoComplete="off"
                data-money-input=""
                value={draft.buybackPerGram}
                aria-invalid={error?.field === "buybackPerGram" || undefined}
                onChange={(event) => {
                  const control = event.currentTarget;
                  const native = event.nativeEvent;
                  const next = formatRupiahInput({
                    previous: draft.buybackPerGram,
                    raw: control.value,
                    caret: control.selectionStart ?? control.value.length,
                    inputType:
                      native instanceof InputEvent
                        ? native.inputType
                        : undefined,
                    data: native instanceof InputEvent ? native.data : null,
                    selectionBefore: consumeSelectionBefore(control),
                  });
                  restoreCaret("buybackPerGram", next.text, next.caret);
                  change("buybackPerGram", next.text);
                }}
              />
              {error?.field === "buybackPerGram" && (
                <span role="alert" className="field-error">
                  {error.message}
                </span>
              )}
            </div>
          </fieldset>
          {error && !error.field && (
            <p role="alert" className="field-error">
              {error.message} Isian Anda tetap tersedia.
            </p>
          )}
          {price && error?.code === "stale" && (
            <button
              className="control"
              type="button"
              onClick={() => setReload(true)}
            >
              Muat ulang harga manual
            </button>
          )}
          <div className="account-actions">
            <button
              className="control"
              type="button"
              disabled={pending}
              onClick={() => {
                if (dirty) setDiscard(true);
                else onCancel();
              }}
            >
              Batal
            </button>
            <button className="primary-action" type="submit" disabled={pending}>
              {pending
                ? "Menyimpan…"
                : price
                  ? "Simpan perubahan harga"
                  : "Simpan harga manual"}
            </button>
          </div>
        </form>
      )}
      {pending && blocker.state === "blocked" && (
        <ConfirmDialog
          title="Penyimpanan sedang berlangsung"
          action="Tetap di sini"
          hideCancel
          onCancel={() => blocker.reset()}
          onConfirm={() => blocker.reset()}
        >
          <p>
            Harga manual sedang disimpan. Tunggu sampai selesai sebelum
            meninggalkan halaman.
          </p>
        </ConfirmDialog>
      )}
      {!pending && (discard || blocker.state === "blocked") && (
        <ConfirmDialog
          title="Buang perubahan?"
          action="Buang perubahan"
          onCancel={() => {
            setDiscard(false);
            if (blocker.state === "blocked") blocker.reset();
          }}
          onConfirm={() => {
            allowExit.current = true;
            setDiscard(false);
            if (blocker.state === "blocked") {
              blocker.proceed();
              onCancel();
            } else {
              onCancel();
            }
          }}
        >
          <p>Isian yang belum disimpan akan hilang.</p>
        </ConfirmDialog>
      )}
      {reload && !hideAmounts && price && (
        <ConfirmDialog
          title="Muat ulang harga manual?"
          action="Muat ulang"
          pending={pending}
          onCancel={() => setReload(false)}
          onConfirm={() => {
            if (saving.current) return;
            saving.current = true;
            setPending(true);
            void repo
              .get("goldManualPrices", price.id)
              .then((current) => {
                if (!current) {
                  setReload(false);
                  setError({
                    message: "Harga manual sudah dihapus di tab lain.",
                    code: "deleted",
                  });
                } else {
                  onExisting(current);
                }
              })
              .catch((failure: unknown) => {
                setReload(false);
                report(failure);
              })
              .finally(() => {
                saving.current = false;
                setPending(false);
                restoreFocus();
              });
          }}
        >
          <p>Isian yang belum disimpan akan diganti dengan data terbaru.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

export default function GoldManualPrices({
  profile,
  heldBrands,
  detailOpen = false,
  blockedByOtherEditor = false,
  onEditorActiveChange,
}: {
  profile: Profile;
  heldBrands: readonly string[];
  detailOpen?: boolean;
  blockedByOtherEditor?: boolean;
  onEditorActiveChange?: (active: boolean) => void;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const today = useJakartaToday();
  const { state } = useGoldPrices();
  const automaticPoints = state.status === "ready" ? state.snapshot.points : [];
  const manualPrices = profile.goldManualPrices ?? [];
  const latestAutomatic = latestAutomaticPrices(automaticPoints);
  const references = resolveGoldPriceReferences(automaticPoints, manualPrices);
  const manualByBrand = new Map(
    manualPrices.map((price) => [price.brand, price]),
  );
  const brands = [
    ...new Set([...heldBrands, ...manualPrices.map((price) => price.brand)]),
  ].sort((a, b) => a.localeCompare(b, "id-ID"));
  const customBrands = brands.filter((brand) => !builtins.includes(brand));
  const needsManual =
    brands.length === 0 ||
    brands.some((brand) => latestAutomatic.get(brand)?.publishedDate !== today);
  const [editor, setEditor] = useState<Editor>();
  const [deletion, setDeletion] = useState<GoldManualPrice>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const operation = useRef<string | null>(null);
  const editing = Boolean(editor);

  useEffect(() => {
    if (!editing) return;
    onEditorActiveChange?.(true);
    return () => onEditorActiveChange?.(false);
  }, [editing, onEditorActiveChange]);

  function startAdd() {
    const target =
      brands.find(
        (brand) => latestAutomatic.get(brand)?.publishedDate !== today,
      ) ?? brands[0];
    setNotice("");
    setError("");
    operation.current = null;
    setEditor({ kind: "add", initialBrand: target });
  }

  async function remove() {
    if (!deletion || saving.current || hideAmounts) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      operation.current ??= crypto.randomUUID();
      await deleteGoldManualPrice(repo, operation.current, deletion);
      setDeletion(undefined);
      setNotice("Harga manual dihapus.");
    } catch (failure) {
      setError(asStorageError(failure).message);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <section
      id="gold-manual-prices"
      className="panel cash-editor"
      aria-label="Harga acuan manual"
    >
      <h2>Harga acuan manual</h2>
      <p>
        Buyback manual dipakai bila harga otomatis hari ini belum tersedia.
        Harga otomatis pada tanggal sama atau lebih baru diutamakan.
      </p>
      {notice && <p role="status">{notice}</p>}
      {error && !deletion && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {brands.map((brand) => {
        const manual = manualByBrand.get(brand);
        const reference = references.get(brand);
        return (
          <div key={brand} className="account-preview">
            <h3>Harga {brand}</h3>
            {reference ? (
              <>
                <p>
                  <strong>
                    Acuan aktif:{" "}
                    {reference.kind === "automatic" ? "Otomatis" : "Manual"}
                  </strong>
                </p>
                <p>
                  Buyback acuan <Nominal value={reference.buybackPerGram} />{" "}
                  /gram
                </p>
                <p>
                  Sumber {reference.source} ·{" "}
                  <time dateTime={reference.publishedDate}>
                    {historyDate(reference.publishedDate)}
                  </time>
                </p>
                <p>{priorityText[reference.reason]}</p>
                {reference.kind === "automatic" &&
                  reference.publishedDate !== today &&
                  !manual && (
                    <p>Harga terakhir; harga hari ini belum tersedia.</p>
                  )}
              </>
            ) : (
              <p>Belum ada harga.</p>
            )}
            {manual && (
              <>
                <p>
                  <strong>Manual</strong> · Harga tersimpan{" "}
                  <Nominal value={manual.buybackPerGram} /> /gram
                </p>
                <p>
                  Sumber Manual ·{" "}
                  <time dateTime={manual.publishedDate}>
                    {historyDate(manual.publishedDate)}
                  </time>
                </p>
                {!hideAmounts && (
                  <div className="account-actions">
                    <button
                      className="control"
                      type="button"
                      disabled={
                        Boolean(editor) || detailOpen || blockedByOtherEditor
                      }
                      onClick={() => {
                        setNotice("");
                        setError("");
                        operation.current = null;
                        setEditor({ kind: "edit", price: manual });
                      }}
                    >
                      Ubah harga manual <span className="sr-only">{brand}</span>
                    </button>
                    <button
                      className="control"
                      type="button"
                      disabled={
                        Boolean(editor) || detailOpen || blockedByOtherEditor
                      }
                      onClick={() => {
                        setNotice("");
                        setError("");
                        operation.current = null;
                        setDeletion(manual);
                      }}
                    >
                      Hapus harga manual{" "}
                      <span className="sr-only">{brand}</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
      {!editor && !detailOpen && !hideAmounts && needsManual && (
        <button
          type="button"
          className="control"
          disabled={blockedByOtherEditor}
          onClick={startAdd}
        >
          Isi harga manual
        </button>
      )}
      {!detailOpen && editor && (
        <ManualPriceEditor
          key={
            editor.kind === "edit"
              ? editor.price.id + ":" + editor.price.revision
              : "add"
          }
          editor={editor}
          today={today}
          customBrands={customBrands}
          onCancel={() => setEditor(undefined)}
          onDone={() => {
            setEditor(undefined);
            setNotice("Harga manual tersimpan.");
          }}
          onExisting={(price) => setEditor({ kind: "edit", price })}
        />
      )}
      {deletion && !hideAmounts && (
        <ConfirmDialog
          title={`Hapus harga manual ${deletion.brand}?`}
          action="Hapus harga manual"
          danger
          pending={pending}
          onCancel={() => {
            setDeletion(undefined);
            setError("");
          }}
          onConfirm={() => void remove()}
        >
          <p>
            Harga transaksi dan saldo emas tidak berubah. Acuan akan kembali
            memakai harga otomatis yang tersedia.
          </p>
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}
