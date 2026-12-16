import { useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import { addRupiah } from "../domain/money";
import { historyEntries } from "../history/history";
import SourceDetail from "../history/SourceDetail";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import { usePreferences } from "../preferences/preferences";
import {
  cashImpact,
  commitCash,
  isEditableCash,
  latestFirst,
  type BalanceImpact,
  type EditableCash,
} from "./cash-records";
import ConfirmDialog from "./ConfirmDialog";
import { BalanceChanges, TransactionForm } from "./TransactionForm";
import { LiabilityForm } from "../liabilities/LiabilityForm";
import GoldDetail from "../gold/GoldDetail";
import { isGoldRow } from "../gold/gold-row";
import { GoldTransactionEditPage } from "../gold/GoldTransactionPage";

const displayDate = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function cashDate(date: string) {
  return displayDate.format(new Date(`${date}T00:00:00Z`));
}

function accountName(profile: Profile, id: string) {
  return (
    profile.accounts.find((account) => account.id === id)?.name ?? "Rekening"
  );
}

function AccountPath({
  profile,
  row,
}: {
  profile: Profile;
  row: EditableCash;
}) {
  return (
    <>
      {accountName(profile, row.accountId)}
      {row.kind === "transfer" && (
        <>
          {" "}
          <span aria-hidden="true">→</span>
          <span className="sr-only">ke</span>{" "}
          {accountName(profile, row.destinationId)}
        </>
      )}
    </>
  );
}

function displayAmount(row: EditableCash) {
  return row.kind === "expense" ? -row.amount : row.amount;
}

export function CashRows({
  profile,
  limit,
}: {
  profile: Profile;
  limit?: number;
}) {
  const records = latestFirst(profile.transactions)
    .filter(isEditableCash)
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
                <AccountPath profile={profile} row={row} />
              </small>
            </span>
            <span>
              <Nominal
                value={displayAmount(row)}
                signed={row.kind !== "transfer"}
              />
              {row.kind === "transfer" && (
                <small className="cash-row-fee">
                  Biaya <Nominal value={row.fee} />
                </small>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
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
  if (existing && isGoldRow(existing)) {
    return (
      <GoldTransactionEditPage
        base="/riwayat"
        showTitle={false}
        initialRow={existing}
      />
    );
  }
  if (transactionId && (!existing || !isEditableCash(existing))) {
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
      existing={existing && isEditableCash(existing) ? existing : undefined}
      returnTo={returnTo}
    />
  );
}

export function CashEditorPage() {
  const { state } = useProfile();
  const { id } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const liabilityKind =
    searchParams.get("jenis") === "paylater"
      ? "paylater"
      : searchParams.get("jenis") === "utang"
        ? "debt"
        : undefined;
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
      {state.status === "ready" && liabilityKind && !id ? (
        <LiabilityForm
          key={liabilityKind}
          profile={state.profile}
          presetKind={liabilityKind}
          returnTo="/tagihan"
        />
      ) : (
        state.status === "ready" && (
          <Editor
            key={id ?? "create"}
            profile={state.profile}
            transactionId={id}
            returnTo={returnTo}
          />
        )
      )}
    </>
  );
}

function Detail({ profile, row }: { profile: Profile; row: EditableCash }) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const account = profile.accounts.find(({ id }) => id === row.accountId);
  const category = profile.categories.find(({ id }) => id === row.categoryId);
  const destination =
    row.kind === "transfer"
      ? profile.accounts.find(({ id }) => id === row.destinationId)
      : undefined;
  const canChange =
    account?.archivedAt === null &&
    (row.kind !== "transfer" || destination?.archivedAt === null);
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const [confirm, setConfirm] = useState<{
    row: EditableCash;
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
  return (
    <section className="panel cash-editor" aria-label="Rincian transaksi">
      <h2>{row.title}</h2>
      <Nominal value={displayAmount(row)} signed={row.kind !== "transfer"} />
      <dl className="cash-impacts">
        <div>
          <dt>Jenis</dt>
          <dd>
            {row.kind === "transfer"
              ? "Transfer"
              : row.kind === "expense"
                ? "Pengeluaran"
                : "Pemasukan"}
          </dd>
        </div>
        <div>
          <dt>Rekening</dt>
          <dd>
            <AccountPath profile={profile} row={row} />
          </dd>
        </div>
        {row.kind === "transfer" ? (
          <>
            <div>
              <dt>Biaya transfer</dt>
              <dd>
                <Nominal value={row.fee} />
              </dd>
            </div>
            <div>
              <dt>Total debit rekening asal</dt>
              <dd>
                <Nominal value={addRupiah(row.amount, row.fee)} />
              </dd>
            </div>
          </>
        ) : (
          <div>
            <dt>Kategori</dt>
            <dd>
              {category?.name ?? "Kategori"}
              {category?.archivedAt && " (arsip)"}
            </dd>
          </div>
        )}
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
      {!hideAmounts && canChange ? (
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
              value={displayAmount(confirm.row)}
              signed={confirm.row.kind !== "transfer"}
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
  const entries =
    profile && (!row || !isEditableCash(row))
      ? historyEntries(profile.transactions, profile.liabilities)
      : [];
  const source = entries.find((item) => item.id === id);
  return (
    <>
      <PageTitle title="Detail transaksi" />
      {profile &&
        (row && isGoldRow(row) ? (
          <GoldDetail
            key={row.id}
            profile={profile}
            row={row}
            base="/riwayat"
          />
        ) : row && isEditableCash(row) ? (
          <Detail key={row.id} row={row} profile={profile} />
        ) : source ? (
          <SourceDetail profile={profile} entry={source} entries={entries} />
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
