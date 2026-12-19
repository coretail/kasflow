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
import type { Entity } from "../data/schema";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import { formatGoldWeight, normalizeGoldBrand } from "../domain/gold";
import { formatRupiahInput } from "../domain/money";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import ConfirmDialog from "../transactions/ConfirmDialog";
import { useBeforeInputSelection } from "../useBeforeInputSelection";
import { useCaretRestore } from "../useCaretRestore";
import { useCommitFocus } from "../useCommitFocus";
import {
  commitGoldCorrection,
  previewGoldCorrection,
  type GoldCorrectionImpact,
} from "./corrections";
import {
  createGoldOpening,
  GoldInputError,
  type GoldOpeningDraft,
} from "./ledger";
import { GoldWeight } from "./holdings";

type Opening = Entity<"goldOpenings">;
type Editor = { kind: "add" } | { kind: "edit"; opening: Opening };
const builtins = ["ANTAM", "UBS", "Galeri 24"];
const integerFormat = new Intl.NumberFormat("id-ID");

function snapshot(profile: Profile) {
  return {
    openings: profile.goldOpenings,
    transactions: profile.transactions,
    accounts: profile.accounts,
    startDate: profile.settings!.startDate,
  };
}

function Impact({ impact }: { impact: GoldCorrectionImpact }) {
  return (
    <div className="account-preview">
      <p>Saldo awal emas tidak mengubah kas.</p>
      <dl className="cash-impacts">
        {impact.brands.map((item) => (
          <div key={item.brand}>
            <dt>{item.brand}</dt>
            <dd>
              Sebelum <GoldWeight units={item.before} /> Setelah{" "}
              <GoldWeight units={item.after} />
            </dd>
          </div>
        ))}
        <div>
          <dt>Total emas</dt>
          <dd>
            Sebelum <GoldWeight units={impact.totalWeight.before} /> Setelah{" "}
            <GoldWeight units={impact.totalWeight.after} />
          </dd>
        </div>
        {"openingCost" in impact.before && (
          <div>
            <dt>Modal awal</dt>
            <dd>
              Sebelum{" "}
              {impact.before.openingCost === null ? (
                "Belum diketahui"
              ) : (
                <Nominal value={impact.before.openingCost} />
              )}
              {impact.after && "openingCost" in impact.after && (
                <>
                  {" "}
                  Setelah{" "}
                  {impact.after.openingCost === null ? (
                    "Belum diketahui"
                  ) : (
                    <Nominal value={impact.after.openingCost} />
                  )}
                </>
              )}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function OpeningEditor({
  editor,
  profile,
  onCancel,
  onDone,
  onExisting,
}: {
  editor: Editor;
  profile: Profile;
  onCancel: () => void;
  onDone: () => void;
  onExisting: (opening: Opening) => void;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const opening = editor.kind === "edit" ? editor.opening : undefined;
  const [initial] = useState(() => ({
    brand:
      opening && builtins.includes(opening.brand)
        ? opening.brand
        : opening
          ? "Lainnya"
          : "ANTAM",
    customBrand:
      opening && !builtins.includes(opening.brand) ? opening.brand : "",
    weight: opening ? formatGoldWeight(opening.weightUnits) : "",
    openingCost:
      opening?.openingCost == null
        ? ""
        : integerFormat.format(opening.openingCost),
  }));
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<{
    message: string;
    field?: string;
    code?: string;
  }>();
  const [duplicate, setDuplicate] = useState<Opening>();
  const [impact, setImpact] = useState<GoldCorrectionImpact>();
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
  useBeforeUnload((event) => {
    if (!allowExit.current && (dirty || saving.current)) event.preventDefault();
  });
  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);

  function change(field: keyof typeof draft, value: string) {
    operation.current = null;
    setDraft((current) => ({ ...current, [field]: value }));
    setError(undefined);
    setDuplicate(undefined);
    setImpact(undefined);
  }

  function value(): GoldOpeningDraft {
    return {
      brand: draft.brand === "Lainnya" ? draft.customBrand : draft.brand,
      weight: draft.weight,
      openingCost: draft.openingCost,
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
    try {
      const data = value();
      let normalized = "";
      try {
        normalized = normalizeGoldBrand(data.brand);
      } catch {
        /* service reports the field error */
      }
      const existing = profile.goldOpenings.find(
        (row) => row.brand === normalized && row.id !== opening?.id,
      );
      if (existing) {
        setDuplicate(existing);
        throw new GoldInputError("brand", "Saldo awal merek ini sudah ada.");
      }
      if (opening && !impact) {
        const change = {
          target: "opening",
          action: "update",
          id: opening.id,
          revision: opening.revision,
          draft: data,
        } as const;
        setImpact(
          previewGoldCorrection(
            snapshot(profile),
            change,
            todayInJakarta(new Date()),
          ).impact,
        );
        return;
      }
      saving.current = true;
      setPending(true);
      operation.current ??= crypto.randomUUID();
      if (opening && impact) {
        await commitGoldCorrection(
          repo,
          operation.current,
          {
            target: "opening",
            action: "update",
            id: opening.id,
            revision: opening.revision,
            draft: data,
          },
          impact,
          todayInJakarta(new Date()),
        );
      } else {
        await createGoldOpening(repo, operation.current, data);
      }
      allowExit.current = true;
      onDone();
    } catch (failure) {
      setImpact(undefined);
      if (
        failure instanceof GoldInputError &&
        failure.field === "brand" &&
        failure.brand
      ) {
        try {
          const current = await repo.list("goldOpenings");
          setDuplicate(
            current.find(
              (row) => row.brand === failure.brand && row.id !== opening?.id,
            ),
          );
        } catch {
          /* preserve the original failure and draft */
        }
      }
      report(failure);
    } finally {
      saving.current = false;
      setPending(false);
      restoreFocus();
    }
  }

  return (
    <section className="account-preview" aria-labelledby={`${id}-heading`}>
      <h3 ref={heading} tabIndex={-1} id={`${id}-heading`}>
        {opening ? `Koreksi saldo awal ${opening.brand}` : "Catat saldo awal"}
      </h3>
      {hideAmounts ? (
        <p>Tampilkan nominal untuk mengisi atau mengubah saldo awal.</p>
      ) : (
        <form
          ref={attachForm}
          className="account-form"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <fieldset disabled={pending || Boolean(impact)}>
            <div className="account-field">
              <label htmlFor={`${id}-brand`}>Merek</label>
              <select
                id={`${id}-brand`}
                name="brand"
                className="control"
                value={draft.brand}
                onChange={(e) => change("brand", e.target.value)}
                aria-invalid={error?.field === "brand" || undefined}
              >
                {builtins.map((brand) => (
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
                    onChange={(e) => change("customBrand", e.target.value)}
                    aria-invalid={error?.field === "brand" || undefined}
                  />
                </>
              )}
              {error?.field === "brand" && (
                <span role="alert" className="field-error">
                  {error.message}
                </span>
              )}
              {duplicate && (
                <button
                  type="button"
                  className="control"
                  onClick={() => onExisting(duplicate)}
                >
                  Buka saldo awal {duplicate.brand} (mengganti isian)
                </button>
              )}
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-weight`}>Berat (gram)</label>
              <input
                id={`${id}-weight`}
                name="weight"
                className="control"
                inputMode="decimal"
                autoComplete="off"
                value={draft.weight}
                onChange={(e) => change("weight", e.target.value)}
                aria-invalid={error?.field === "weight" || undefined}
              />
              {error?.field === "weight" && (
                <span role="alert" className="field-error">
                  {error.message}
                </span>
              )}
            </div>
            <div className="account-field">
              <label htmlFor={`${id}-cost`}>Total modal awal (opsional)</label>
              <small>Kosongkan jika tidak tahu harga perolehan</small>
              <input
                id={`${id}-cost`}
                name="openingCost"
                className="control"
                inputMode="numeric"
                autoComplete="off"
                data-money-input=""
                value={draft.openingCost}
                aria-invalid={error?.field === "openingCost" || undefined}
                onChange={(event) => {
                  const control = event.currentTarget;
                  const native = event.nativeEvent;
                  const next = formatRupiahInput({
                    previous: draft.openingCost,
                    raw: control.value,
                    caret: control.selectionStart ?? control.value.length,
                    inputType:
                      native instanceof InputEvent
                        ? native.inputType
                        : undefined,
                    data: native instanceof InputEvent ? native.data : null,
                    selectionBefore: consumeSelectionBefore(control),
                  });
                  restoreCaret("openingCost", next.text, next.caret);
                  change("openingCost", next.text);
                }}
              />
              {error?.field === "openingCost" && (
                <span role="alert" className="field-error">
                  {error.message}
                </span>
              )}
            </div>
          </fieldset>
          {impact && (
            <>
              <h4>Konfirmasi dampak koreksi</h4>
              <Impact impact={impact} />
            </>
          )}
          {error && !error.field && (
            <p role="alert" className="field-error">
              {error.message} Isian Anda tetap tersedia.
            </p>
          )}
          {opening && error?.code === "stale" && (
            <button
              className="control"
              type="button"
              onClick={() => setReload(true)}
            >
              Muat ulang saldo awal
            </button>
          )}
          <div className="account-actions">
            <button
              className="control"
              type="button"
              disabled={pending}
              onClick={() =>
                impact
                  ? setImpact(undefined)
                  : dirty
                    ? setDiscard(true)
                    : onCancel()
              }
            >
              {impact ? "Ubah isian" : "Batal"}
            </button>
            <button className="primary-action" type="submit" disabled={pending}>
              {pending
                ? "Menyimpan…"
                : opening
                  ? impact
                    ? "Simpan koreksi"
                    : "Tinjau koreksi"
                  : "Simpan saldo awal"}
            </button>
          </div>
        </form>
      )}
      {(discard || blocker.state === "blocked") && (
        <ConfirmDialog
          title="Buang perubahan?"
          action="Buang perubahan"
          onCancel={() => {
            setDiscard(false);
            if (blocker.state === "blocked") blocker.reset();
          }}
          onConfirm={() => {
            if (blocker.state === "blocked") {
              blocker.proceed();
              onCancel();
            } else onCancel();
          }}
        >
          <p>Isian yang belum disimpan akan hilang.</p>
        </ConfirmDialog>
      )}
      {reload && !hideAmounts && opening && (
        <ConfirmDialog
          title="Muat ulang saldo awal?"
          action="Muat ulang"
          pending={pending}
          onCancel={() => setReload(false)}
          onConfirm={() => {
            if (saving.current) return;
            saving.current = true;
            setPending(true);
            void repo
              .get("goldOpenings", opening.id)
              .then((current) => {
                if (!current) {
                  setReload(false);
                  setError({
                    message: "Saldo awal sudah dihapus di tab lain.",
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

export default function GoldOpenings({
  profile,
  detailOpen = false,
  blockedByOtherEditor = false,
  onEditorActiveChange,
}: {
  profile: Profile;
  detailOpen?: boolean;
  blockedByOtherEditor?: boolean;
  onEditorActiveChange?: (active: boolean) => void;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const [editor, setEditor] = useState<Editor>();
  const [deletion, setDeletion] = useState<{
    opening: Opening;
    impact: GoldCorrectionImpact;
  }>();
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

  function startDelete(opening: Opening) {
    setError("");
    operation.current = null;
    try {
      const impact = previewGoldCorrection(
        snapshot(profile),
        {
          target: "opening",
          action: "delete",
          id: opening.id,
          revision: opening.revision,
        },
        todayInJakarta(new Date()),
      ).impact;
      setDeletion({ opening, impact });
    } catch (failure) {
      setError(asStorageError(failure).message);
    }
  }
  async function remove() {
    if (!deletion || saving.current || hideAmounts) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      operation.current ??= crypto.randomUUID();
      await commitGoldCorrection(
        repo,
        operation.current,
        {
          target: "opening",
          action: "delete",
          id: deletion.opening.id,
          revision: deletion.opening.revision,
        },
        deletion.impact,
        todayInJakarta(new Date()),
      );
      setDeletion(undefined);
      setNotice("Saldo awal emas dihapus.");
    } catch (failure) {
      setError(asStorageError(failure).message);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <div id="gold-openings" className="account-stack">
      <h2>Saldo awal emas</h2>
      <p>Emas yang dimiliki pada awal pembukuan, tanpa mutasi kas.</p>
      {notice && <p role="status">{notice}</p>}
      {error && !deletion && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {profile.goldOpenings.map((row) => (
        <div key={row.id} className="account-preview">
          <h3>{row.brand}</h3>
          <p>
            Berat awal <GoldWeight units={row.weightUnits} />
          </p>
          <p>
            Modal awal{" "}
            {row.openingCost === null && !hideAmounts ? (
              "Belum diketahui"
            ) : (
              <Nominal value={row.openingCost} />
            )}
          </p>
          {!hideAmounts && (
            <div className="account-actions">
              <button
                className="control"
                type="button"
                disabled={Boolean(editor) || detailOpen || blockedByOtherEditor}
                onClick={() => {
                  setNotice("");
                  setError("");
                  setEditor({ kind: "edit", opening: row });
                }}
              >
                {row.openingCost === null
                  ? "Lengkapi modal awal"
                  : "Koreksi saldo awal"}{" "}
                <span className="sr-only">{row.brand}</span>
              </button>
              {row.openingCost === null && (
                <button
                  className="control"
                  type="button"
                  disabled={
                    Boolean(editor) || detailOpen || blockedByOtherEditor
                  }
                  onClick={() => {
                    setNotice("");
                    setError("");
                    setEditor({ kind: "edit", opening: row });
                  }}
                >
                  Koreksi saldo awal{" "}
                  <span className="sr-only">{row.brand}</span>
                </button>
              )}
              <button
                className="control"
                type="button"
                disabled={Boolean(editor) || detailOpen || blockedByOtherEditor}
                onClick={() => startDelete(row)}
              >
                Hapus saldo awal <span className="sr-only">{row.brand}</span>
              </button>
            </div>
          )}
        </div>
      ))}
      {!editor && !hideAmounts && (
        <button
          type="button"
          className="control"
          disabled={detailOpen || blockedByOtherEditor}
          onClick={() => {
            setNotice("");
            setError("");
            setEditor({ kind: "add" });
          }}
        >
          Catat saldo awal
        </button>
      )}
      {!detailOpen && editor && (
        <OpeningEditor
          key={
            editor.kind === "edit"
              ? editor.opening.id + ":" + editor.opening.revision
              : "add"
          }
          editor={editor}
          profile={profile}
          onCancel={() => setEditor(undefined)}
          onDone={() => {
            setEditor(undefined);
            setNotice("Saldo awal emas tersimpan.");
          }}
          onExisting={(opening) => setEditor({ kind: "edit", opening })}
        />
      )}
      {deletion && !hideAmounts && (
        <ConfirmDialog
          title={`Hapus saldo awal ${deletion.opening.brand}?`}
          action="Hapus saldo awal"
          danger
          pending={pending}
          onCancel={() => {
            setDeletion(undefined);
            setError("");
          }}
          onConfirm={() => void remove()}
        >
          <Impact impact={deletion.impact} />
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
