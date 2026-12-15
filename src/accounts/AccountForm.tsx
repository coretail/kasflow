import { useId, useRef, useState, type FormEvent } from "react";
import { asStorageError } from "../data/storage-error";
import { formatRupiahInput, parseRupiah } from "../domain/money";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import { AccountInputError, type AccountDraft } from "./accounts";

interface BalancePreview {
  before: number;
  after: number;
}

interface AccountFormProps {
  initial: AccountDraft;
  today: string;
  earliest?: string;
  dateLabel?: string;
  dateLocked?: boolean;
  submitLabel: string;
  preview?: (draft: AccountDraft) => BalancePreview;
  onSave: (
    draft: AccountDraft,
    operationId: string,
    confirmed?: BalancePreview,
  ) => Promise<unknown>;
  onDone: () => void;
  onCancel?: () => void;
}

function isNegative(value: string) {
  try {
    return parseRupiah(value) < 0;
  } catch {
    return false;
  }
}

export default function AccountForm({
  initial,
  today,
  earliest,
  dateLabel = "Tanggal awal rekening",
  dateLocked,
  submitLabel,
  preview,
  onSave,
  onDone,
  onCancel,
}: AccountFormProps) {
  const { hideAmounts } = usePreferences();
  const prefix = useId();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<{
    message: string;
    field?: keyof AccountDraft;
  }>();
  const [confirmed, setConfirmed] = useState<BalancePreview>();
  const [pending, setPending] = useState(false);
  const currentOperation = useRef<string | null>(null);
  const saving = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const confirmRef = useRef<HTMLHeadingElement>(null);
  // Selection captured on beforeinput, consumed by the next balance change.
  const selectionBefore = useRef<{ start: number; end: number } | null>(null);

  function change(field: keyof AccountDraft, value: string) {
    currentOperation.current = null;
    setDraft({ ...draft, [field]: value });
    setConfirmed(undefined);
    setError(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || hideAmounts) return;
    setError(undefined);
    try {
      if (preview && !confirmed) {
        setConfirmed(preview(draft));
        requestAnimationFrame(() => confirmRef.current?.focus());
        return;
      }
      currentOperation.current ??= crypto.randomUUID();
      saving.current = true;
      setPending(true);
      await onSave(draft, currentOperation.current, confirmed);
      onDone();
    } catch (failure) {
      setConfirmed(undefined);
      if (failure instanceof AccountInputError) {
        setError({ message: failure.message, field: failure.field });
        requestAnimationFrame(() => {
          const input = formRef.current?.elements.namedItem(failure.field);
          if (input instanceof HTMLElement) input.focus();
        });
      } else {
        setError({ message: asStorageError(failure).message });
      }
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  function fieldProps(field: keyof AccountDraft) {
    return {
      id: `${prefix}-${field}`,
      name: field,
      value: draft[field],
      onBeforeInput: (event: FormEvent<HTMLInputElement>) => {
        if (field !== "openingBalance") {
          selectionBefore.current = null;
          return;
        }
        const input = event.currentTarget;
        if (input.selectionStart !== null && input.selectionEnd !== null) {
          selectionBefore.current = {
            start: input.selectionStart,
            end: input.selectionEnd,
          };
        }
      },
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        if (field !== "openingBalance") {
          change(field, event.target.value);
          return;
        }
        const control = event.currentTarget;
        const { value, selectionStart } = control;
        const native = event.nativeEvent;
        const next = formatRupiahInput({
          previous: draft.openingBalance,
          raw: value,
          caret: selectionStart ?? value.length,
          inputType:
            native instanceof InputEvent ? native.inputType : undefined,
          data: native instanceof InputEvent ? native.data : null,
          signed: true,
          selectionBefore: selectionBefore.current ?? undefined,
        });
        selectionBefore.current = null;
        change(field, next.text);
        requestAnimationFrame(() => {
          if (document.activeElement === control)
            control.setSelectionRange(next.caret, next.caret);
        });
      },
      "aria-invalid": error?.field === field || undefined,
      "aria-describedby":
        error?.field === field ? `${prefix}-error` : undefined,
    };
  }

  function fieldError(field: keyof AccountDraft) {
    return (
      error?.field === field && (
        <span role="alert" id={`${prefix}-error`} className="field-error">
          {error.message}
        </span>
      )
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={(event) => void submit(event)}
      className="account-form"
      noValidate
    >
      <fieldset disabled={pending || Boolean(confirmed)}>
        <div className="account-field">
          <label htmlFor={`${prefix}-name`}>Nama rekening</label>
          <input
            className="control"
            autoComplete="off"
            required
            {...fieldProps("name")}
          />
          {fieldError("name")}
        </div>
        <div className="account-field">
          <label htmlFor={`${prefix}-openingDate`}>{dateLabel}</label>
          <input
            className="control"
            type="date"
            min={earliest}
            max={today}
            readOnly={dateLocked}
            required
            {...fieldProps("openingDate")}
          />
          {dateLocked && (
            <small>
              Tanggal awal terkunci karena rekening sudah memiliki mutasi.
            </small>
          )}
          {fieldError("openingDate")}
        </div>
        {hideAmounts ? (
          <p>
            Tampilkan nominal lewat tombol privasi untuk mengisi saldo awal.
          </p>
        ) : (
          <div className="account-field">
            <label htmlFor={`${prefix}-openingBalance`}>Saldo awal (Rp)</label>
            <input
              className="control"
              inputMode="text"
              autoComplete="off"
              spellCheck={false}
              required
              {...fieldProps("openingBalance")}
            />
            {fieldError("openingBalance")}
            {isNegative(draft.openingBalance) && (
              <small>Saldo awal negatif. Anda tetap bisa menyimpan.</small>
            )}
          </div>
        )}
      </fieldset>
      {confirmed && (
        <section
          className="account-preview"
          aria-labelledby={`${prefix}-confirm`}
        >
          <h3 ref={confirmRef} id={`${prefix}-confirm`} tabIndex={-1}>
            Konfirmasi koreksi saldo awal
          </h3>
          <dl>
            <div>
              <dt>Saldo awal lama</dt>
              <dd>
                <Nominal value={parseRupiah(initial.openingBalance)} />
              </dd>
            </div>
            <div>
              <dt>Saldo awal baru</dt>
              <dd>
                <Nominal value={parseRupiah(draft.openingBalance)} />
              </dd>
            </div>
            <div>
              <dt>Saldo aktual sebelum</dt>
              <dd>
                <Nominal value={confirmed.before} />
              </dd>
            </div>
            <div>
              <dt>Saldo aktual setelah</dt>
              <dd>
                <Nominal value={confirmed.after} />
              </dd>
            </div>
          </dl>
        </section>
      )}
      {error && !error.field && (
        <p className="field-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="account-actions">
        {confirmed ? (
          <button
            className="control"
            type="button"
            disabled={pending}
            onClick={() => setConfirmed(undefined)}
          >
            Ubah isian
          </button>
        ) : (
          onCancel && (
            <button
              className="control"
              type="button"
              disabled={pending}
              onClick={onCancel}
            >
              Batal
            </button>
          )
        )}
        <button
          className="primary-action"
          type="submit"
          disabled={pending || hideAmounts}
        >
          {pending ? "Menyimpan…" : confirmed ? "Simpan koreksi" : submitLabel}
        </button>
      </div>
    </form>
  );
}
