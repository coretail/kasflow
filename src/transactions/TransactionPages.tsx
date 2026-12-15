import { useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import { usePreferences } from "../preferences/preferences";
import {
  cashImpact,
  commitCash,
  isDailyTransaction,
  latestFirst,
  type BalanceImpact,
  type DailyTransaction,
} from "./cash-records";
import ConfirmDialog from "./ConfirmDialog";
import { BalanceChanges, TransactionForm } from "./TransactionForm";

const displayDate = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function cashDate(date: string) {
  return displayDate.format(new Date(`${date}T00:00:00Z`));
}

export function DailyRows({
  profile,
  limit,
}: {
  profile: Profile;
  limit?: number;
}) {
  const records = latestFirst(profile.transactions)
    .filter(isDailyTransaction)
    .slice(0, limit);
  if (!records.length) return <p>Belum ada transaksi.</p>;
  return (
    <ul className="cash-ledger">
      {records.map((row) => (
        <li key={row.id}>
          <Link to={`/riwayat/${row.id}`} className="cash-row">
            <span>
              <strong>{row.title}</strong>
              <small>
                <time dateTime={row.date}>{cashDate(row.date)}</time>
                {" · "}
                {profile.accounts.find(({ id }) => id === row.accountId)
                  ?.name ?? "Rekening"}
              </small>
            </span>
            <Nominal
              value={row.kind === "expense" ? -row.amount : row.amount}
              signed
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function LedgerPage() {
  const { state } = useProfile();
  return (
    <>
      <PageTitle title="Riwayat" />
      {state.status === "ready" && (
        <section className="panel max-w-[720px]" aria-label="Daftar transaksi">
          <DailyRows profile={state.profile} />
        </section>
      )}
    </>
  );
}

function Editor({
  profile,
  transactionId,
  returnTo,
}: {
  profile: Profile;
  transactionId?: string;
  returnTo: string;
}) {
  // The form keeps the revision it opened with until the user reloads or leaves.
  const [existing] = useState(() =>
    profile.transactions.find(({ id }) => id === transactionId),
  );
  if (transactionId && (!existing || !isDailyTransaction(existing))) {
    return (
      <section className="panel cash-editor">
        <p>Transaksi tidak ditemukan.</p>
        <Link className="text-link" to="/riwayat">
          Kembali ke Riwayat
        </Link>
      </section>
    );
  }
  return (
    <TransactionForm
      profile={profile}
      existing={existing && isDailyTransaction(existing) ? existing : undefined}
      returnTo={returnTo}
    />
  );
}

export function CashEditorPage() {
  const { state } = useProfile();
  const { id } = useParams();
  const location = useLocation();
  const origin: unknown = location.state?.returnTo;
  const returnTo = id
    ? `/riwayat/${id}`
    : typeof origin === "string" &&
        /^\/(?:riwayat(?:\/[\w-]+)?|pengaturan|emas|tagihan(?:\/[\w-]+)?|mulai)?$/.test(
          origin,
        )
      ? origin
      : "/";
  return (
    <>
      <PageTitle title={id ? "Ubah transaksi" : "Tambah catatan"} />
      {state.status === "ready" && (
        <Editor
          key={id ?? "create"}
          profile={state.profile}
          transactionId={id}
          returnTo={returnTo}
        />
      )}
    </>
  );
}

function Detail({ profile, row }: { profile: Profile; row: DailyTransaction }) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const account = profile.accounts.find(({ id }) => id === row.accountId);
  const category = profile.categories.find(({ id }) => id === row.categoryId);
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const [confirm, setConfirm] = useState<{
    row: DailyTransaction;
    impacts: BalanceImpact[];
  }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function openDelete() {
    setError("");
    operation.current = null;
    try {
      setConfirm({
        row,
        impacts: cashImpact(
          profile.accounts,
          profile.transactions,
          todayInJakarta(new Date()),
          row,
        ),
      });
    } catch (failure) {
      setError(asStorageError(failure).message);
    }
  }

  async function remove() {
    if (!confirm || saving.current || hideAmounts) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      operation.current ??= crypto.randomUUID();
      await commitCash(
        repo,
        operation.current,
        {
          kind: "delete",
          id: confirm.row.id,
          revision: confirm.row.revision,
          approved: confirm.impacts,
        },
        todayInJakarta(new Date()),
      );
      void navigate("/riwayat", {
        replace: true,
        state: { notice: "Transaksi dihapus." },
      });
    } catch (failure) {
      setError(asStorageError(failure).message);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  const signedAmount = row.kind === "expense" ? -row.amount : row.amount;
  return (
    <section className="panel cash-editor" aria-label="Rincian transaksi">
      <h2>{row.title}</h2>
      <Nominal value={signedAmount} signed />
      <dl className="cash-impacts">
        <div>
          <dt>Jenis</dt>
          <dd>{row.kind === "expense" ? "Pengeluaran" : "Pemasukan"}</dd>
        </div>
        <div>
          <dt>Rekening</dt>
          <dd>{account?.name ?? "Rekening"}</dd>
        </div>
        <div>
          <dt>Kategori</dt>
          <dd>
            {category?.name ?? "Kategori"}
            {category?.archivedAt && " (arsip)"}
          </dd>
        </div>
        <div>
          <dt>Tanggal</dt>
          <dd>
            <time dateTime={row.date}>{cashDate(row.date)}</time>
          </dd>
        </div>
        {!hideAmounts && row.notes && (
          <div>
            <dt>Catatan</dt>
            <dd>{row.notes}</dd>
          </div>
        )}
      </dl>
      {!hideAmounts && account?.archivedAt === null ? (
        <div className="account-actions">
          <Link className="control" to={`/riwayat/${row.id}/ubah`}>
            Ubah transaksi
          </Link>
          <button className="control" type="button" onClick={openDelete}>
            Hapus transaksi
          </button>
        </div>
      ) : (
        <p>
          {hideAmounts
            ? "Tampilkan nominal sebelum mengubah atau menghapus transaksi."
            : "Rekening transaksi ini sudah diarsipkan."}
        </p>
      )}
      {!confirm && error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <Link className="text-link" to="/riwayat">
        Kembali ke Riwayat
      </Link>
      {confirm && !hideAmounts && (
        <ConfirmDialog
          title={`Hapus ${confirm.row.title}?`}
          action="Hapus transaksi"
          danger
          onCancel={() => {
            setConfirm(undefined);
            setError("");
          }}
          onConfirm={() => void remove()}
          pending={pending}
        >
          <p>
            <Nominal
              value={
                confirm.row.kind === "expense"
                  ? -confirm.row.amount
                  : confirm.row.amount
              }
              signed
            />
          </p>
          <BalanceChanges impacts={confirm.impacts} profile={profile} />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}

export function CashDetailPage() {
  const { id } = useParams();
  const { state } = useProfile();
  const profile = state.status === "ready" ? state.profile : undefined;
  const row = profile?.transactions.find((item) => item.id === id);
  return (
    <>
      <PageTitle title="Detail transaksi" />
      {profile &&
        (row && isDailyTransaction(row) ? (
          <Detail key={row.id} row={row} profile={profile} />
        ) : (
          <section className="panel cash-editor">
            <p>Transaksi tidak ditemukan.</p>
            <Link className="text-link" to="/riwayat">
              Kembali ke Riwayat
            </Link>
          </section>
        ))}
    </>
  );
}
