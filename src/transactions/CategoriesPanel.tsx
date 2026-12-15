import { useId, useRef, useState, type FormEvent } from "react";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import type { Entity } from "../data/schema";
import { asStorageError } from "../data/storage-error";
import { commitCategory } from "./categories";
import type { DailyKind } from "./cash-records";
import ConfirmDialog from "./ConfirmDialog";

type Category = Entity<"categories">;
type Action =
  | { kind: "create"; categoryKind: DailyKind }
  | { kind: "rename" | "archive"; category: Category };

function CategoryEditor({
  action,
  cancel,
  done,
}: {
  action: Action;
  cancel: () => void;
  done: (message: string) => void;
}) {
  const { repo } = useProfile();
  const id = useId();
  const [name, setName] = useState(
    action.kind === "create" ? "" : action.category.name,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const operation = useRef<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  async function save() {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      operation.current ??= crypto.randomUUID();
      if (action.kind === "create") {
        await commitCategory(repo, operation.current, {
          kind: "create",
          name,
          categoryKind: action.categoryKind,
        });
        done("Kategori ditambahkan.");
      } else if (action.kind === "rename") {
        await commitCategory(repo, operation.current, {
          kind: "rename",
          id: action.category.id,
          revision: action.category.revision,
          name,
        });
        done("Kategori diperbarui.");
      } else {
        await commitCategory(repo, operation.current, {
          kind: "archive",
          id: action.category.id,
          revision: action.category.revision,
        });
        done("Kategori diarsipkan.");
      }
    } catch (failure) {
      setError(asStorageError(failure).message);
      requestAnimationFrame(() => field.current?.focus());
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  if (action.kind === "archive")
    return (
      <ConfirmDialog
        title={`Arsipkan kategori ${action.category.name}?`}
        action="Arsipkan kategori"
        pending={pending}
        onCancel={cancel}
        onConfirm={() => void save()}
      >
        <p>Transaksi lama tetap menampilkan kategori ini.</p>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </ConfirmDialog>
    );

  function submit(event: FormEvent) {
    event.preventDefault();
    void save();
  }
  return (
    <form className="account-preview" onSubmit={submit} noValidate>
      <div className="account-field">
        <label htmlFor={id}>
          {action.kind === "create" ? "Nama kategori baru" : "Nama kategori"}
        </label>
        <input
          id={id}
          ref={field}
          className="control"
          required
          value={name}
          disabled={pending}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            operation.current = null;
            setError("");
            setName(event.target.value);
          }}
        />
        {error && (
          <p id={`${id}-error`} className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="account-actions">
        <button
          className="control"
          type="button"
          disabled={pending}
          onClick={cancel}
        >
          Batal
        </button>
        <button className="primary-action" type="submit" disabled={pending}>
          {pending ? "Menyimpan…" : "Simpan kategori"}
        </button>
      </div>
    </form>
  );
}

export default function CategoriesPanel({ profile }: { profile: Profile }) {
  const [action, setAction] = useState<Action>();
  const [notice, setNotice] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const addButtons = useRef<
    Partial<Record<DailyKind, HTMLButtonElement | null>>
  >({});

  function open(next: Action, button: HTMLButtonElement) {
    setNotice("");
    trigger.current = button;
    setAction(next);
    if (next.kind !== "archive")
      requestAnimationFrame(() =>
        button
          .closest("section")
          ?.querySelector<HTMLInputElement>("form input")
          ?.focus(),
      );
  }

  function close(message?: string) {
    if (message) setNotice(message);
    const kind =
      action?.kind === "create" ? action.categoryKind : action?.category.kind;
    setAction(undefined);
    requestAnimationFrame(() => {
      const old = trigger.current;
      if (old && old.isConnected) old.focus();
      else if (kind) addButtons.current[kind]?.focus();
    });
  }

  return (
    <details className="panel">
      <summary className="account-summary">Kategori</summary>
      {notice && <p role="status">{notice}</p>}
      {(["income", "expense"] as const).map((kind) => {
        const label = kind === "income" ? "Pemasukan" : "Pengeluaran";
        const rows = profile.categories
          .filter((row) => row.kind === kind)
          .toSorted(
            (a, b) =>
              Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)) ||
              a.name.localeCompare(b.name, "id"),
          );
        const editing =
          action?.kind === "create"
            ? action.categoryKind === kind
            : action?.category.kind === kind;
        return (
          <section key={kind} aria-label={`Kategori ${label.toLowerCase()}`}>
            <h3 className="account-subheading">{label}</h3>
            <ul className="category-list">
              {rows.map((row) => (
                <li key={row.id}>
                  <span>
                    {row.name}
                    {row.systemKey && " · Sistem"}
                    {row.archivedAt && " · Arsip"}
                  </span>
                  {!row.archivedAt && !row.systemKey && (
                    <div className="account-actions">
                      <button
                        className="control"
                        type="button"
                        disabled={Boolean(action)}
                        aria-label={`Ubah kategori ${row.name}`}
                        onClick={(e) =>
                          open(
                            { kind: "rename", category: row },
                            e.currentTarget,
                          )
                        }
                      >
                        Ubah
                      </button>
                      <button
                        className="control"
                        type="button"
                        disabled={Boolean(action)}
                        aria-label={`Arsipkan kategori ${row.name}`}
                        onClick={(e) =>
                          open(
                            { kind: "archive", category: row },
                            e.currentTarget,
                          )
                        }
                      >
                        Arsipkan
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <button
              className="control mt-2"
              type="button"
              disabled={Boolean(action)}
              ref={(element) => {
                addButtons.current[kind] = element;
              }}
              onClick={(e) =>
                open({ kind: "create", categoryKind: kind }, e.currentTarget)
              }
            >
              Tambah kategori {label.toLowerCase()}
            </button>
            {editing && action && (
              <CategoryEditor
                action={action}
                cancel={() => close()}
                done={close}
              />
            )}
          </section>
        );
      })}
    </details>
  );
}
