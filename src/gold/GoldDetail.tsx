import { useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import { historyDate } from "../history/history";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import { usePreferences } from "../preferences/preferences";
import ConfirmDialog from "../transactions/ConfirmDialog";
import {
  commitGoldCorrection,
  previewGoldCorrection,
  type GoldCorrectionImpact,
} from "./corrections";
import GoldImpact from "./GoldImpact";
import { isGoldRow, type GoldRow } from "./gold-row";
import { GoldWeight } from "./holdings";

export function GoldDetailPage() {
  const { id } = useParams();
  const { state } = useProfile();
  const profile = state.status === "ready" ? state.profile : undefined;
  const row = profile?.transactions.find((item) => item.id === id);
  return (
    <>
      <PageTitle title="Detail transaksi emas" />
      {profile &&
        (row && isGoldRow(row) ? (
          <GoldDetail profile={profile} row={row} base="/emas" />
        ) : (
          <section className="panel cash-editor">
            <p>Transaksi emas tidak ditemukan.</p>
            <Link className="text-link" to="/emas">
              Kembali ke Emas
            </Link>
          </section>
        ))}
    </>
  );
}

export default function GoldDetail({
  profile,
  row,
  base,
}: {
  profile: Profile;
  row: GoldRow;
  base: "/emas" | "/riwayat";
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const location = useLocation();
  const returnNotice =
    typeof location.state?.returnNotice === "string"
      ? location.state.returnNotice
      : undefined;
  const [confirmation, setConfirmation] = useState<{
    row: GoldRow;
    impact: GoldCorrectionImpact;
  }>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const account = profile.accounts.find((item) => item.id === row.accountId);
  const canChange = account?.archivedAt === null;

  function startDelete() {
    setError("");
    operation.current = null;
    if (!canChange) {
      setError("Rekening transaksi ini sudah diarsipkan.");
      return;
    }
    try {
      const { impact } = previewGoldCorrection(
        {
          openings: profile.goldOpenings,
          transactions: profile.transactions,
          accounts: profile.accounts,
          startDate: profile.settings!.startDate,
        },
        {
          target: "transaction",
          action: "delete",
          id: row.id,
          revision: row.revision,
        },
        todayInJakarta(new Date()),
      );
      setConfirmation({ row, impact });
    } catch (failure) {
      setError(asStorageError(failure).message);
    }
  }
  async function remove() {
    if (!confirmation || saving.current || hideAmounts) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      operation.current ??= crypto.randomUUID();
      await commitGoldCorrection(
        repo,
        operation.current,
        {
          target: "transaction",
          action: "delete",
          id: confirmation.row.id,
          revision: confirmation.row.revision,
        },
        confirmation.impact,
        todayInJakarta(new Date()),
      );
      setConfirmation(undefined);
      void navigate(base, {
        replace: true,
        state: {
          notice: "Transaksi emas dihapus.",
          deletedGoldId: confirmation.row.id,
        },
      });
    } catch (failure) {
      setError(asStorageError(failure).message);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  return (
    <section className="panel cash-editor" aria-label="Rincian transaksi emas">
      <h2>{row.title}</h2>
      <Nominal
        value={row.kind === "gold_buy" ? -row.amount : row.amount}
        signed
      />
      <dl className="cash-impacts">
        <div>
          <dt>Tanggal</dt>
          <dd>
            <time dateTime={row.date}>{historyDate(row.date)}</time>
          </dd>
        </div>
        <div>
          <dt>Merek</dt>
          <dd>{row.gold.brand}</dd>
        </div>
        <div>
          <dt>Berat</dt>
          <dd>
            <GoldWeight units={row.gold.weightUnits} />
          </dd>
        </div>
        <div>
          <dt>Harga saat transaksi</dt>
          <dd>
            <Nominal value={row.gold.pricePerGram} /> /gram
          </dd>
        </div>
        <div>
          <dt>Rekening</dt>
          <dd>
            {account?.name ?? "Rekening"}
            {account?.archivedAt && " (arsip)"}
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
          <Link
            className="control"
            to={`${base}/${row.id}/ubah`}
            state={{ returnNotice, fromHistory: true }}
          >
            Ubah transaksi emas
          </Link>
          <button className="control" type="button" onClick={startDelete}>
            Hapus transaksi emas
          </button>
        </div>
      ) : (
        <p>
          {hideAmounts
            ? "Tampilkan nominal sebelum mengubah atau menghapus transaksi."
            : "Rekening transaksi ini sudah diarsipkan. Transaksi tetap dapat dilihat di riwayat, tetapi tidak dapat diubah atau dihapus."}
        </p>
      )}
      {!confirmation && error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <Link
        className="text-link"
        to={base}
        state={
          base === "/emas" && returnNotice
            ? { notice: returnNotice }
            : undefined
        }
      >
        Kembali ke {base === "/emas" ? "Emas" : "Riwayat"}
      </Link>
      {confirmation && !hideAmounts && (
        <ConfirmDialog
          title={`Hapus ${confirmation.row.title}?`}
          action="Hapus transaksi emas"
          danger
          pending={pending}
          onCancel={() => {
            setConfirmation(undefined);
            setError("");
          }}
          onConfirm={() => void remove()}
        >
          <GoldImpact impact={confirmation.impact} profile={profile} />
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
