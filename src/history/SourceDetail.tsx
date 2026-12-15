import { Link } from "react-router";
import type { Profile } from "../accounts/accounts";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import { historyDate, historyKinds, type HistoryEntry } from "./history";

export default function SourceDetail({
  entry,
  entries,
  profile,
}: {
  entry: HistoryEntry;
  entries: readonly HistoryEntry[];
  profile: Profile;
}) {
  const { hideAmounts } = usePreferences();
  const account = profile.accounts.find(({ id }) => id === entry.accountId);
  const liability = entry.liability;
  const liabilityHasPayments = liability
    ? profile.payments.some((row) => row.liabilityId === liability.id)
    : false;
  const payment =
    entry.kind === "repayment" && entry.transaction
      ? profile.payments.find(
          (row) => row.transactionId === entry.transaction?.id,
        )
      : undefined;
  const source =
    entry.kind === "repayment" && entry.liability
      ? entries.find(
          (row) =>
            row.liability?.id === entry.liability?.id &&
            row.kind !== "repayment",
        )
      : undefined;

  return (
    <section className="panel cash-editor" aria-label="Rincian transaksi">
      <h2>{entry.title}</h2>
      <Nominal value={entry.amount} signed={entry.cash} />
      {!entry.cash && <p>Tanpa arus kas</p>}
      <dl className="cash-impacts">
        <div>
          <dt>Jenis</dt>
          <dd>{historyKinds[entry.kind]}</dd>
        </div>
        <div>
          <dt>Tanggal</dt>
          <dd>
            <time dateTime={entry.date}>{historyDate(entry.date)}</time>
          </dd>
        </div>
        {entry.party && (
          <div>
            <dt>Pihak</dt>
            <dd>{entry.party}</dd>
          </div>
        )}
        {account && (
          <div>
            <dt>Rekening</dt>
            <dd>{account.name}</dd>
          </div>
        )}
        {!hideAmounts && entry.notes && (
          <div>
            <dt>Catatan</dt>
            <dd>{entry.notes}</dd>
          </div>
        )}
      </dl>
      {source && (
        <Link className="text-link" to={`/riwayat/${source.id}`}>
          Lihat transaksi asal
        </Link>
      )}
      {liability && (
        <div className="account-actions">
          <Link className="control" to={`/tagihan/${liability.id}`}>
            Lihat tagihan
          </Link>
          {payment && (
            <Link
              className="control"
              to={`/tagihan/${liability.id}/pembayaran/${payment.id}`}
            >
              Lihat pembayaran
            </Link>
          )}
          {!hideAmounts && !liabilityHasPayments && (
            <Link className="control" to={`/tagihan/${liability.id}/ubah`}>
              Ubah tagihan
            </Link>
          )}
        </div>
      )}
      <p>
        <Link className="text-link" to="/riwayat">
          Kembali ke Riwayat
        </Link>
      </p>
    </section>
  );
}
