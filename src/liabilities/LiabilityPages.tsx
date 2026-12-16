import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import { asStorageError } from "../data/storage-error";
import { todayInJakarta } from "../domain/calendar";
import { historyDate } from "../history/history";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import { usePreferences } from "../preferences/preferences";
import { useJakartaToday } from "../useJakartaToday";
import type { BalanceImpact } from "../transactions/cash-records";
import ConfirmDialog from "../transactions/ConfirmDialog";
import { BalanceChanges } from "../transactions/TransactionForm";
import {
  deleteLiability,
  findLoanIn,
  liabilityImpacts,
  obligationStatusLabels,
  summarizeLiability,
  type LiabilitySummary,
} from "./liabilities";
import {
  installmentUrgency,
  partitionBills,
  urgencyLabels,
  type ContractBill,
} from "./due-dates";
import { LiabilityForm, type ExistingLiability } from "./LiabilityForm";

const kindLabels = { debt: "Utang", paylater: "PayLater" } as const;
const originLabels = { new: "Baru", existing: "Sudah ada" } as const;

type BillsTab = "active" | "settled";
const billsStorageKey = "kasflow:bills-view";

function readBillsView(): { tab: BillsTab; y: number; id: string } | null {
  try {
    const raw = sessionStorage.getItem(billsStorageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "tab" in parsed &&
      (parsed.tab === "active" || parsed.tab === "settled") &&
      "y" in parsed &&
      typeof parsed.y === "number" &&
      "id" in parsed &&
      typeof parsed.id === "string"
    ) {
      return { tab: parsed.tab, y: parsed.y, id: parsed.id };
    }
  } catch {
    // Corrupt or unavailable storage simply starts on the active tab.
  }
  return null;
}

function billSummaries(profile: Profile): LiabilitySummary[] {
  return profile.liabilities.map((liability) =>
    summarizeLiability(
      liability,
      profile.installments,
      profile.payments,
      profile.transactions,
    ),
  );
}

function progressText(bill: ContractBill) {
  const { settledCount, progressTotal } = bill.summary.result;
  return `${settledCount} dari ${progressTotal} lunas`;
}

function UrgencyBadge({ bill }: { bill: ContractBill }) {
  return (
    <span className={`urgency-badge urgency-${bill.urgency}`}>
      {urgencyLabels[bill.urgency]}
    </span>
  );
}

export function BillsPage() {
  const { state } = useProfile();
  const location = useLocation();
  const navigate = useNavigate();
  const today = useJakartaToday();
  const profile = state.status === "ready" ? state.profile : undefined;
  // Navigations that mean "show active bills" (for example after creating
  // a bill, or from the home active-obligations summary) carry this request
  // instead of restoring whichever tab was open before.
  const requestedTab: BillsTab | undefined =
    location.state?.billsTab === "active" ? "active" : undefined;
  const [savedView] = useState(readBillsView);
  const [tab, setTab] = useState<BillsTab>(
    requestedTab ?? savedView?.tab ?? "active",
  );
  const restored = useRef(false);
  const parts = profile
    ? partitionBills(billSummaries(profile), today)
    : { active: [], settled: [] };
  const bills = tab === "active" ? parts.active : parts.settled;

  useEffect(() => {
    if (!requestedTab) return;
    try {
      sessionStorage.setItem(
        billsStorageKey,
        JSON.stringify({ tab: requestedTab, y: 0, id: "" }),
      );
    } catch {
      // Tab persistence is best-effort only.
    }
  }, [requestedTab]);

  // The tab request belongs to this navigation only. Replacing the current
  // history entry without it stops a later browser Back to this entry from
  // reapplying the request over the tab the user has since chosen.
  useEffect(() => {
    if (!requestedTab) return;
    restored.current = true;
    const notice =
      typeof location.state?.notice === "string"
        ? location.state.notice
        : undefined;
    navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: notice ? { notice } : null,
    });
  }, [
    location.hash,
    location.pathname,
    location.search,
    location.state,
    navigate,
    requestedTab,
  ]);

  useEffect(() => {
    if (restored.current || !profile || !savedView) return;
    // A navigation that explicitly requests a tab never restores scroll
    // position or focus saved earlier, even for the same tab.
    if (requestedTab) {
      restored.current = true;
      return;
    }
    restored.current = true;
    const frame = requestAnimationFrame(() => {
      const link = document.getElementById(`bill-entry-${savedView.id}`);
      link?.focus({ preventScroll: true });
      window.scrollTo(0, savedView.y);
    });
    return () => cancelAnimationFrame(frame);
  }, [profile, requestedTab, savedView]);

  function remember(event: MouseEvent<HTMLAnchorElement>, id: string) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    try {
      sessionStorage.setItem(
        billsStorageKey,
        JSON.stringify({ tab, y: window.scrollY, id }),
      );
    } catch {
      // Scroll restoration is best-effort only.
    }
  }

  function changeTab(next: BillsTab) {
    setTab(next);
    try {
      sessionStorage.setItem(
        billsStorageKey,
        JSON.stringify({ tab: next, y: 0, id: "" }),
      );
    } catch {
      // Tab persistence is best-effort only.
    }
    restored.current = true;
  }

  const totalBills = parts.active.length + parts.settled.length;
  const onlyNoDue =
    tab === "active" &&
    parts.active.length > 0 &&
    parts.active.every((bill) => bill.urgency === "none");

  return (
    <>
      <PageTitle title="Tagihan" />
      <section className="panel" aria-label="Daftar tagihan">
        {state.status === "loading" ? (
          <p role="status">Membuka tagihan…</p>
        ) : totalBills === 0 ? (
          <>
            <p>Belum ada tagihan. Catat utang atau pembelian PayLater.</p>
            <Link className="primary-action" to="/baru?jenis=utang">
              Tambah tagihan
            </Link>
          </>
        ) : (
          <>
            <div
              className="bill-tabs"
              role="tablist"
              aria-label="Kelompok tagihan"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "active"}
                className="bill-tab"
                data-active={tab === "active" || undefined}
                onClick={() => changeTab("active")}
              >
                Aktif ({parts.active.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "settled"}
                className="bill-tab"
                data-active={tab === "settled" || undefined}
                onClick={() => changeTab("settled")}
              >
                Lunas ({parts.settled.length})
              </button>
            </div>
            {bills.length === 0 ? (
              <p>
                {tab === "active"
                  ? "Tidak ada tagihan aktif."
                  : "Belum ada tagihan lunas."}
              </p>
            ) : (
              <>
                {onlyNoDue && (
                  <p>Tagihan berikut tidak memiliki jadwal jatuh tempo.</p>
                )}
                <ul className="cash-ledger">
                  {bills.map((bill) => {
                    const { liability } = bill.summary;
                    const settledTab = tab === "settled";
                    return (
                      <li key={liability.id}>
                        <Link
                          id={`bill-entry-${liability.id}`}
                          to={`/tagihan/${liability.id}`}
                          className="cash-row"
                          onClick={(event) => remember(event, liability.id)}
                        >
                          <span>
                            <strong>{liability.title}</strong>
                            <small>
                              {liability.party} · {kindLabels[liability.kind]}
                            </small>
                            <small>
                              {settledTab ? (
                                <>Lunas · {progressText(bill)}</>
                              ) : (
                                <>
                                  {bill.dueDate
                                    ? `Jatuh tempo ${historyDate(bill.dueDate)}`
                                    : "Tanpa tempo"}
                                  {" · "}
                                  {progressText(bill)} ·{" "}
                                  {
                                    obligationStatusLabels[
                                      bill.summary.result.status
                                    ]
                                  }
                                </>
                              )}
                            </small>
                            <small>
                              <UrgencyBadge bill={bill} />
                            </small>
                          </span>
                          <span>
                            <Nominal
                              value={
                                settledTab
                                  ? liability.totalDue
                                  : bill.summary.remaining
                              }
                            />
                            <small>
                              {settledTab ? (
                                "total tagihan"
                              ) : (
                                <>
                                  cicilan terkait{" "}
                                  <Nominal value={bill.installmentRemaining} />
                                </>
                              )}
                            </small>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            <div className="account-actions">
              <Link className="control" to="/baru?jenis=utang">
                Tambah tagihan
              </Link>
            </div>
          </>
        )}
      </section>
    </>
  );
}

function DeleteSection({
  profile,
  summary,
}: {
  profile: Profile;
  summary: LiabilitySummary;
}) {
  const { repo } = useProfile();
  const { hideAmounts } = usePreferences();
  const navigate = useNavigate();
  const operation = useRef<string | null>(null);
  const saving = useRef(false);
  const [confirm, setConfirm] = useState<BalanceImpact[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const loanIn = findLoanIn(profile.transactions, summary.liability.id);
  const hasPayments = profile.payments.some(
    (row) => row.liabilityId === summary.liability.id,
  );

  function openDelete() {
    setError("");
    operation.current = null;
    try {
      setConfirm(
        liabilityImpacts(
          profile.accounts,
          profile.transactions,
          todayInJakarta(new Date()),
          loanIn,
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
      await deleteLiability(
        repo,
        operation.current,
        summary.liability.id,
        summary.liability.revision,
        confirm,
        todayInJakarta(new Date()),
      );
      void navigate("/tagihan", {
        replace: true,
        state: { notice: "Tagihan dihapus." },
      });
    } catch (failure) {
      setError(asStorageError(failure).message);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  if (hasPayments) {
    return (
      <>
        <p>
          Batalkan pembayaran terkait sebelum mengubah jadwal. Struktur tagihan
          terkunci selama masih ada pembayaran; hanya pihak dan judul yang dapat
          diubah.
        </p>
        {!hideAmounts && (
          <div className="account-actions">
            <Link
              className="control"
              to={`/tagihan/${summary.liability.id}/ubah`}
            >
              Ubah tagihan
            </Link>
          </div>
        )}
      </>
    );
  }
  return (
    <>
      {!hideAmounts ? (
        <div className="account-actions">
          <Link
            className="control"
            to={`/tagihan/${summary.liability.id}/ubah`}
          >
            Ubah tagihan
          </Link>
          <button className="control" type="button" onClick={openDelete}>
            Hapus tagihan
          </button>
        </div>
      ) : (
        <p>Tampilkan nominal sebelum mengubah atau menghapus tagihan.</p>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {confirm && !hideAmounts && (
        <ConfirmDialog
          title={`Hapus ${summary.liability.title}?`}
          action="Hapus tagihan"
          danger
          pending={pending}
          onCancel={() => {
            setConfirm(undefined);
            setError("");
          }}
          onConfirm={() => void remove()}
        >
          <p>
            Kontrak beserta seluruh jadwal cicilan akan dihapus
            {loanIn ? " dan pencairan terkait dibalik" : ""}. Saldo rekening
            dipulihkan tanpa transaksi kompensasi baru.
          </p>
          <BalanceChanges impacts={confirm} profile={profile} />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

function BillDetail({
  profile,
  summary,
}: {
  profile: Profile;
  summary: LiabilitySummary;
}) {
  const { liability, loanIn, paid, remaining, result } = summary;
  const { hideAmounts } = usePreferences();
  const today = useJakartaToday();
  const disbursementAccount = loanIn
    ? profile.accounts.find(({ id }) => id === loanIn.accountId)
    : undefined;
  const paymentHistory = result.payments.toSorted(
    (a, b) =>
      b.transaction.date.localeCompare(a.transaction.date) ||
      b.transaction.createdAt.localeCompare(a.transaction.createdAt) ||
      b.payment.id.localeCompare(a.payment.id),
  );
  return (
    <section className="panel cash-editor" aria-label="Rincian tagihan">
      <h2>{liability.title}</h2>
      <Nominal value={remaining} />
      <dl className="cash-impacts">
        <div>
          <dt>Pihak</dt>
          <dd>{liability.party}</dd>
        </div>
        <div>
          <dt>Jenis</dt>
          <dd>
            {kindLabels[liability.kind]} · {originLabels[liability.origin]}
          </dd>
        </div>
        <div>
          <dt>Tanggal pencatatan</dt>
          <dd>
            <time dateTime={liability.recordedDate}>
              {historyDate(liability.recordedDate)}
            </time>
          </dd>
        </div>
        <div>
          <dt>Total kewajiban</dt>
          <dd>
            <Nominal value={liability.totalDue} />
          </dd>
        </div>
        {loanIn && (
          <>
            <div>
              <dt>Dana diterima</dt>
              <dd>
                <Nominal value={loanIn.amount} />
              </dd>
            </div>
            <div>
              <dt>Rekening pencairan</dt>
              <dd>{disbursementAccount?.name ?? "Rekening"}</dd>
            </div>
          </>
        )}
        <div>
          <dt>Jumlah dibayar</dt>
          <dd>
            <Nominal value={paid} />
          </dd>
        </div>
        <div>
          <dt>Sisa kewajiban</dt>
          <dd>
            <Nominal value={remaining} />
          </dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{obligationStatusLabels[result.status]}</dd>
        </div>
        <div>
          <dt>Progres</dt>
          <dd>
            {result.settledCount}/{result.progressTotal} lunas
          </dd>
        </div>
        <div>
          <dt>Tenor</dt>
          <dd>{liability.term} bulan</dd>
        </div>
        {liability.kind === "paylater" || loanIn === undefined ? (
          <div>
            <dt>Arus kas saat dicatat</dt>
            <dd>Tanpa arus kas</dd>
          </div>
        ) : null}
      </dl>
      <h3>Jadwal cicilan</h3>
      <ol className="cash-ledger">
        {result.perInstallment.map((item) => {
          const urgency = installmentUrgency(item, today);
          const { row, remaining: rowRemaining, status } = item;
          return (
            <li key={row.id} className="cash-row">
              <span>
                <strong>Cicilan ke-{row.sequence}</strong>
                <small>
                  {row.dueDate ? historyDate(row.dueDate) : "Tanpa tempo"}
                  {" · "}
                  {obligationStatusLabels[status]}
                  {urgency !== "settled" && urgency !== "none" && (
                    <> · {urgencyLabels[urgency]}</>
                  )}
                </small>
              </span>
              <Nominal value={rowRemaining} />
            </li>
          );
        })}
      </ol>
      {remaining > 0 && !hideAmounts && (
        <div className="account-actions">
          <Link
            className="primary-action"
            to={`/tagihan/${liability.id}/bayar`}
          >
            Bayar
          </Link>
          <Link
            className="control"
            to={`/tagihan/${liability.id}/bayar?lunasi=1`}
          >
            Lunasi
          </Link>
        </div>
      )}
      {paymentHistory.length > 0 && (
        <>
          <h3>Riwayat pembayaran</h3>
          <ul className="cash-ledger">
            {paymentHistory.map(({ payment, transaction }) => {
              const account = profile.accounts.find(
                ({ id }) => id === transaction.accountId,
              );
              return (
                <li key={payment.id}>
                  <Link
                    to={`/tagihan/${liability.id}/pembayaran/${payment.id}`}
                    className="cash-row"
                  >
                    <span>
                      <strong>{transaction.title}</strong>
                      <small>
                        {historyDate(transaction.date)} ·{" "}
                        {account?.name ?? "Rekening"}
                      </small>
                    </span>
                    <Nominal value={-transaction.amount} signed />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <DeleteSection profile={profile} summary={summary} />
      <p>
        <Link className="text-link" to="/tagihan">
          Kembali ke Tagihan
        </Link>
      </p>
    </section>
  );
}

export function BillDetailPage() {
  const { id } = useParams();
  const { state } = useProfile();
  const profile = state.status === "ready" ? state.profile : undefined;
  const liability = profile?.liabilities.find((row) => row.id === id);
  return (
    <>
      <PageTitle title="Detail tagihan" />
      {profile &&
        (liability ? (
          <BillDetail
            key={liability.id}
            profile={profile}
            summary={summarizeLiability(
              liability,
              profile.installments,
              profile.payments,
              profile.transactions,
            )}
          />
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

export function LiabilityEditorPage() {
  const { id } = useParams();
  const { state } = useProfile();
  const profile = state.status === "ready" ? state.profile : undefined;
  const liability = profile?.liabilities.find((row) => row.id === id);
  let existing: ExistingLiability | undefined;
  if (profile && liability) {
    existing = {
      liability,
      installments: profile.installments.filter(
        (row) => row.liabilityId === liability.id,
      ),
      loanIn: findLoanIn(profile.transactions, liability.id),
      hasPayments: profile.payments.some(
        (row) => row.liabilityId === liability.id,
      ),
    };
  }
  return (
    <>
      <PageTitle title="Ubah tagihan" />
      {profile &&
        (existing ? (
          <LiabilityForm
            key={existing.liability.id}
            profile={profile}
            existing={existing}
            returnTo={`/tagihan/${existing.liability.id}`}
          />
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
