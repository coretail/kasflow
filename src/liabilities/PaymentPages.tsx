import { useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import { formatRupiah } from "../domain/money";
import { historyDate } from "../history/history";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import { usePreferences } from "../preferences/preferences";
import type { BalanceImpact } from "../transactions/cash-records";
import ConfirmDialog from "../transactions/ConfirmDialog";
import { BalanceChanges } from "../transactions/TransactionForm";
import {
  allocatePayments,
  liabilityImpacts,
  type Liability,
  type RepaymentTransaction,
} from "./liabilities";
import { PaymentForm } from "./PaymentForm";
import { deletePayment } from "./payments";

function findLiability(profile: Profile, id: string | undefined) {
  return profile.liabilities.find((row) => row.id === id);
}

function findRepayment(
  profile: Profile,
  paymentId: string | undefined,
): RepaymentTransaction | undefined {
  const payment = profile.payments.find((row) => row.id === paymentId);
  if (!payment) return undefined;
  const transaction = profile.transactions.find(
    (row) => row.id === payment.transactionId,
  );
  if (!transaction || transaction.kind !== "repayment") return undefined;
  return transaction as unknown as RepaymentTransaction;
}

export function CreatePaymentPage() {
  const { id } = useParams();
  const { state } = useProfile();
  const [searchParams] = useSearchParams();
  const settlement = searchParams.get("lunasi") === "1";
  const profile = state.status === "ready" ? state.profile : undefined;
  const liability = profile ? findLiability(profile, id) : undefined;
  const remaining = liability
    ? allocatePayments(
        liability,
        profile?.installments ?? [],
        profile?.payments ?? [],
        profile?.transactions ?? [],
      ).remaining
    : 0;
  return (
    <>
      <PageTitle title={settlement ? "Lunasi tagihan" : "Bayar tagihan"} />
      {profile &&
        (liability ? (
          remaining > 0 ? (
            <PaymentForm
              key={`${liability.id}-${settlement ? "settled" : "pay"}`}
              profile={profile}
              liability={liability}
              mode={{ type: "create", settlement }}
              returnTo={`/tagihan/${liability.id}`}
            />
          ) : (
            <section className="panel cash-editor">
              <p>Tagihan ini sudah lunas.</p>
              <Link className="text-link" to={`/tagihan/${liability.id}`}>
                Kembali ke detail tagihan
              </Link>
            </section>
          )
        ) : (
          <section className="panel cash-editor">
            <p>Tagihan tidak ditemukan.</p>
            <Link className="text-link" to="/tagihan">
              Kembali ke Tagihan
            </Link>
          </section>
        ))}
    </>
  );
}

function PaymentDetail({
  profile,
  liability,
  paymentId,
  transaction,
}: {
  profile: Profile;
  liability: Liability;
  paymentId: string;
  transaction: RepaymentTransaction;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const [confirm, setConfirm] = useState<BalanceImpact[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const account = profile.accounts.find(
    ({ id }) => id === transaction.accountId,
  );
  const result = allocatePayments(
    liability,
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  const detail = result.payments.find((row) => row.payment.id === paymentId);

  function openDelete() {
    setError("");
    operation.current = null;
    try {
      setConfirm(
        liabilityImpacts(
          profile.accounts,
          profile.transactions,
          todayInJakarta(new Date()),
          transaction,
          undefined,
        ),
      );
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
      await deletePayment(
        repo,
        operation.current,
        paymentId,
        transaction.revision,
        confirm,
        todayInJakarta(new Date()),
      );
      void navigate(`/tagihan/${liability.id}`, {
        replace: true,
        state: { notice: "Pembayaran dihapus." },
      });
    } catch (failure) {
      setError(asStorageError(failure).message);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <section className="panel cash-editor" aria-label="Rincian pembayaran">
      <h2>{transaction.title}</h2>
      <Nominal value={-transaction.amount} signed />
      <dl className="cash-impacts">
        <div>
          <dt>Tagihan</dt>
          <dd>
            <Link to={`/tagihan/${liability.id}`}>{liability.title}</Link>
          </dd>
        </div>
        <div>
          <dt>Pihak</dt>
          <dd>{liability.party}</dd>
        </div>
        <div>
          <dt>Rekening pembayaran</dt>
          <dd>{account?.name ?? "Rekening"}</dd>
        </div>
        <div>
          <dt>Tanggal pembayaran</dt>
          <dd>
            <time dateTime={transaction.date}>
              {historyDate(transaction.date)}
            </time>
          </dd>
        </div>
        <div>
          <dt>Sisa kewajiban saat ini</dt>
          <dd>
            <Nominal value={result.remaining} />
          </dd>
        </div>
        <div>
          <dt>Progres saat ini</dt>
          <dd>
            {result.settledCount}/{result.progressTotal} lunas
          </dd>
        </div>
        {!hideAmounts && transaction.notes && (
          <div>
            <dt>Catatan</dt>
            <dd>{transaction.notes}</dd>
          </div>
        )}
      </dl>
      {detail && detail.allocations.length > 0 && (
        <>
          <h3>Dialokasikan ke</h3>
          <ol className="cash-ledger">
            {detail.allocations.map(({ installment, amount }) => (
              <li key={installment.id} className="cash-row">
                <span>
                  <strong>Cicilan ke-{installment.sequence}</strong>
                  <small>
                    {installment.dueDate
                      ? historyDate(installment.dueDate)
                      : "Tanpa tempo"}
                  </small>
                </span>
                <Nominal value={amount} />
              </li>
            ))}
          </ol>
        </>
      )}
      {!hideAmounts ? (
        <div className="account-actions">
          <Link
            className="control"
            to={`/tagihan/${liability.id}/pembayaran/${paymentId}/ubah`}
          >
            Ubah pembayaran
          </Link>
          <button className="control" type="button" onClick={openDelete}>
            Hapus pembayaran
          </button>
        </div>
      ) : (
        <p>Tampilkan nominal sebelum mengubah atau menghapus pembayaran.</p>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <p>
        <Link className="text-link" to={`/tagihan/${liability.id}`}>
          Kembali ke detail tagihan
        </Link>
      </p>
      {confirm && !hideAmounts && (
        <ConfirmDialog
          title={`Hapus pembayaran ${formatRupiah(transaction.amount)}?`}
          action="Hapus pembayaran"
          danger
          pending={pending}
          onCancel={() => {
            setConfirm(undefined);
            setError("");
          }}
          onConfirm={() => void remove()}
        >
          <p>
            Saldo {account?.name ?? "rekening"} naik{" "}
            {formatRupiah(transaction.amount)} dan sisa tagihan{" "}
            {liability.title} naik {formatRupiah(transaction.amount)}.
          </p>
          <BalanceChanges impacts={confirm} profile={profile} />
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

export function PaymentDetailPage() {
  const { id, paymentId } = useParams();
  const { state } = useProfile();
  const profile = state.status === "ready" ? state.profile : undefined;
  const liability = profile ? findLiability(profile, id) : undefined;
  const transaction = profile ? findRepayment(profile, paymentId) : undefined;
  return (
    <>
      <PageTitle title="Detail pembayaran" />
      {profile &&
        (liability && transaction && paymentId ? (
          <PaymentDetail
            key={paymentId}
            profile={profile}
            liability={liability}
            paymentId={paymentId}
            transaction={transaction}
          />
        ) : (
          <section className="panel cash-editor">
            <p>Pembayaran tidak ditemukan.</p>
            <Link className="text-link" to={id ? `/tagihan/${id}` : "/tagihan"}>
              Kembali ke detail tagihan
            </Link>
          </section>
        ))}
    </>
  );
}

export function EditPaymentPage() {
  const { id, paymentId } = useParams();
  const { state } = useProfile();
  const profile = state.status === "ready" ? state.profile : undefined;
  const liability = profile ? findLiability(profile, id) : undefined;
  const payment = profile?.payments.find((row) => row.id === paymentId);
  const transaction = profile ? findRepayment(profile, paymentId) : undefined;
  return (
    <>
      <PageTitle title="Ubah pembayaran" />
      {profile &&
        (liability && payment && transaction ? (
          <PaymentForm
            key={payment.id}
            profile={profile}
            liability={liability}
            mode={{ type: "edit", payment, transaction }}
            returnTo={`/tagihan/${liability.id}/pembayaran/${payment.id}`}
          />
        ) : (
          <section className="panel cash-editor">
            <p>Pembayaran tidak ditemukan.</p>
            <Link className="text-link" to={id ? `/tagihan/${id}` : "/tagihan"}>
              Kembali ke detail tagihan
            </Link>
          </section>
        ))}
    </>
  );
}
