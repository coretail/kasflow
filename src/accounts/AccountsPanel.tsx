import { useRef, useState } from "react";
import { Link } from "react-router";
import type { Entity } from "../data/schema";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import AccountForm from "./AccountForm";
import {
  addAccount,
  archiveAccount,
  correctAccount,
  previewCorrection,
  type Profile,
} from "./accounts";
import { useProfile } from "./profile-context";

type Account = Entity<"accounts">;
type Editor =
  | { kind: "add" }
  | { kind: "correct"; account: Account }
  | { kind: "archive"; account: Account };

function ArchiveConfirmation({
  account,
  onCancel,
  onDone,
}: {
  account: Account;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const operation = useRef<string | null>(null);
  const saving = useRef(false);

  async function confirm() {
    if (saving.current || hideAmounts) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      operation.current ??= crypto.randomUUID();
      await archiveAccount(repo, operation.current, account, new Date());
      onDone();
    } catch (failure) {
      setError(asStorageError(failure).message);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="archive-title">
      <h2 id="archive-title">Arsipkan {account.name}?</h2>
      <p>Rekening arsip tetap tercatat dalam riwayat.</p>
      {hideAmounts && <p>Tampilkan nominal untuk melanjutkan.</p>}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div className="account-actions">
        <button
          className="control"
          type="button"
          disabled={pending}
          onClick={onCancel}
        >
          Batal
        </button>
        <button
          className="control"
          type="button"
          disabled={pending || hideAmounts}
          onClick={() => void confirm()}
        >
          {pending ? "Mengarsipkan…" : "Konfirmasi arsip"}
        </button>
      </div>
    </section>
  );
}

function AccountsEditor({
  editor,
  profile,
  cancel,
  finish,
}: {
  editor: Editor;
  profile: Profile;
  cancel: () => void;
  finish: (message: string) => void;
}) {
  const { repo } = useProfile();
  const today = todayInJakarta(new Date());
  const earliest = profile.settings?.startDate;
  if (!earliest) return null;
  if (editor.kind === "archive") {
    return (
      <ArchiveConfirmation
        account={editor.account}
        onCancel={cancel}
        onDone={() => finish("Rekening diarsipkan.")}
      />
    );
  }
  if (editor.kind === "add") {
    return (
      <section className="panel" aria-labelledby="account-editor-title">
        <h2 id="account-editor-title">Tambah rekening</h2>
        <AccountForm
          initial={{ name: "", openingDate: today, openingBalance: "0" }}
          today={today}
          earliest={earliest}
          submitLabel="Simpan rekening"
          onCancel={cancel}
          onSave={(draft, id) =>
            addAccount(repo, id, draft, todayInJakarta(new Date()))
          }
          onDone={() => finish("Rekening ditambahkan.")}
        />
      </section>
    );
  }
  const { account } = editor;
  const dateLocked = profile.transactions.some(
    (row) => row.accountId === account.id || row.destinationId === account.id,
  );
  return (
    <section className="panel" aria-labelledby="account-editor-title">
      <h2 id="account-editor-title">Koreksi saldo awal {account.name}</h2>
      <AccountForm
        initial={{
          name: account.name,
          openingDate: account.openingDate,
          openingBalance: String(account.openingBalance),
        }}
        today={today}
        earliest={earliest}
        dateLocked={dateLocked}
        submitLabel="Tinjau koreksi"
        onCancel={cancel}
        preview={(draft) =>
          previewCorrection(
            account,
            profile.transactions,
            draft,
            today,
            earliest,
          )
        }
        onSave={(draft, id, confirmed) => {
          if (!confirmed) throw new Error("Pratinjau koreksi belum tersedia");
          return correctAccount(
            repo,
            id,
            account,
            draft,
            confirmed,
            todayInJakarta(new Date()),
          );
        }}
        onDone={() => finish("Koreksi saldo awal tersimpan.")}
      />
    </section>
  );
}

export default function AccountsPanel() {
  const { state } = useProfile();
  const { hideAmounts } = usePreferences();
  const [editor, setEditor] = useState<Editor>();
  const [status, setStatus] = useState("");
  const editorBox = useRef<HTMLDivElement>(null);
  const previousControl = useRef<HTMLButtonElement>(null);
  const sectionTitle = useRef<HTMLHeadingElement>(null);
  if (state.status !== "ready") return null;
  const { profile } = state;
  if (!profile.settings)
    return (
      <section className="panel mb-4 max-w-[560px]">
        <h2>Rekening</h2>
        <Link className="text-link" to="/mulai">
          Mulai mencatat
        </Link>
      </section>
    );

  const active = profile.accounts.filter(
    (account) => account.archivedAt === null,
  );
  const archived = profile.accounts.filter(
    (account) => account.archivedAt !== null,
  );

  function openEditor(next: Editor, trigger: HTMLButtonElement) {
    previousControl.current = trigger;
    setEditor(next);
    setStatus("");
    requestAnimationFrame(() => editorBox.current?.focus());
  }

  function closeEditor(message?: string) {
    setEditor(undefined);
    if (message) setStatus(message);
    requestAnimationFrame(() => {
      if (previousControl.current?.isConnected) previousControl.current.focus();
      else sectionTitle.current?.focus();
    });
  }

  function renderAccounts(accounts: Account[], archivedRows = false) {
    return (
      <ul className="account-list">
        {accounts.map((account) => {
          const balance = profile.balances.byAccount.get(account.id) ?? null;
          return (
            <li key={account.id} className="account-row">
              <div>
                <h3>{account.name}</h3>
                <p>
                  Sejak{" "}
                  <time dateTime={account.openingDate}>
                    {account.openingDate}
                  </time>
                </p>
              </div>
              <div className="account-value">
                <Nominal value={balance} />
                {!hideAmounts && balance !== null && balance < 0 && (
                  <small>Saldo negatif</small>
                )}
              </div>
              {!archivedRows && !hideAmounts && (
                <div className="account-actions">
                  <button
                    className="control"
                    type="button"
                    aria-label={`Koreksi saldo awal ${account.name}`}
                    disabled={Boolean(editor)}
                    onClick={(event) =>
                      openEditor(
                        { kind: "correct", account },
                        event.currentTarget,
                      )
                    }
                  >
                    Koreksi saldo awal
                  </button>
                  {balance === 0 ? (
                    <button
                      className="control"
                      type="button"
                      aria-label={`Arsipkan ${account.name}`}
                      disabled={Boolean(editor)}
                      onClick={(event) =>
                        openEditor(
                          { kind: "archive", account },
                          event.currentTarget,
                        )
                      }
                    >
                      Arsipkan
                    </button>
                  ) : (
                    <small>Arsip tersedia setelah saldo aktual Rp0.</small>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="account-stack mb-4 max-w-[560px]">
      <section className="panel" aria-labelledby="rekening-title">
        <h2 id="rekening-title" ref={sectionTitle} tabIndex={-1}>
          Rekening
        </h2>
        <p>
          Awal pembukuan{" "}
          <time dateTime={profile.settings.startDate}>
            {profile.settings.startDate}
          </time>
        </p>
        {!hideAmounts ? (
          <button
            className="primary-action"
            type="button"
            disabled={Boolean(editor)}
            onClick={(event) =>
              openEditor({ kind: "add" }, event.currentTarget)
            }
          >
            Tambah rekening
          </button>
        ) : (
          <p>Tampilkan nominal untuk mengelola rekening.</p>
        )}
        <h3 className="account-subheading">Aktif</h3>
        {active.length > 0 ? (
          renderAccounts(active)
        ) : (
          <p>Belum ada rekening aktif.</p>
        )}
        {archived.length > 0 && (
          <>
            <h3 className="account-subheading">Arsip</h3>
            {renderAccounts(archived, true)}
          </>
        )}
      </section>
      {editor && (
        <div ref={editorBox} tabIndex={-1}>
          <AccountsEditor
            key={
              editor.kind === "add"
                ? "add"
                : `${editor.kind}-${editor.account.id}`
            }
            editor={editor}
            profile={profile}
            cancel={() => closeEditor()}
            finish={closeEditor}
          />
        </div>
      )}
      <div role="status">{status}</div>
      <details className="panel">
        <summary className="account-summary">Kategori bawaan</summary>
        {(["income", "expense"] as const).map((kind) => (
          <div key={kind}>
            <h3 className="account-subheading">
              {kind === "income" ? "Pemasukan" : "Pengeluaran"}
            </h3>
            <ul className="account-categories">
              {profile.categories
                .filter((category) => category.kind === kind)
                .toSorted((a, b) => a.name.localeCompare(b.name, "id"))
                .map((category) => (
                  <li key={category.id}>
                    {category.name}
                    {category.systemKey && " · Sistem"}
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </details>
    </div>
  );
}
