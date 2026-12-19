import { ArrowRight, CalendarClock, Coins } from "lucide-react";
import { Link } from "react-router";
import AccountsPanel from "./accounts/AccountsPanel";
import { useProfile } from "./accounts/profile-context";
import Nominal from "./Nominal";
import { reportPeriod } from "./domain/calendar";
import { useJakartaToday } from "./useJakartaToday";
import { periodCashFlow } from "./domain/cash-flow";
import PageTitle from "./PageTitle";
import { usePreferences, type Theme } from "./preferences/preferences";
import {
  activeObligations,
  summarizeLiability,
} from "./liabilities/liabilities";
import { summarizeNextBill, urgencyLabels } from "./liabilities/due-dates";
import { historyDate } from "./history/history";
import { CashRows } from "./transactions/TransactionPages";
import { GoldEstimateNote } from "./gold/GoldPortfolio";
import { GoldWeight } from "./gold/holdings";
import { useGoldValuation } from "./gold/useGoldValuation";
import { goldEstimateUnavailable } from "./gold/valuation";

export function HomePage() {
  const { state } = useProfile();
  const { hideAmounts } = usePreferences();
  const today = useJakartaToday();
  const profile = state.status === "ready" ? state.profile : undefined;
  const { holdings: gold, valuation } = useGoldValuation(profile);
  const balance = profile?.settings ? profile.balances.total : null;
  let obligations: number | null = null;
  if (profile?.settings) {
    try {
      obligations = activeObligations(
        profile.liabilities,
        profile.installments,
        profile.payments,
        profile.transactions,
      );
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  let net: number | null = null;
  let nextBill: ReturnType<typeof summarizeNextBill> | null = null;
  if (profile?.settings) {
    try {
      nextBill = summarizeNextBill(
        profile.liabilities.map((liability) =>
          summarizeLiability(
            liability,
            profile.installments,
            profile.payments,
            profile.transactions,
          ),
        ),
        today,
      );
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  if (profile?.settings) {
    try {
      net = periodCashFlow(
        profile.transactions,
        reportPeriod("monthly", today),
      ).net;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return (
    <>
      <PageTitle title="Beranda" />
      <div className="dashboard-grid">
        <section className="panel balance-panel" aria-labelledby="saldo-title">
          <h2 id="saldo-title">Saldo aktual</h2>
          <Nominal value={balance} />
          {profile?.settings && (
            <>
              <p>Kewajiban aktif</p>
              <Nominal value={obligations} />
            </>
          )}
          {profile && !profile.settings && (
            <>
              <p>Tambahkan rekening untuk melihat saldo.</p>
              <Link className="primary-action" to="/mulai">
                Mulai mencatat <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </>
          )}
          {!hideAmounts && balance !== null && balance < 0 && (
            <p>Saldo keseluruhan negatif.</p>
          )}
        </section>
        <section className="panel quick-panel" aria-labelledby="tagihan-title">
          <h2 id="tagihan-title">
            <CalendarClock size={20} aria-hidden="true" /> Tagihan berikutnya
          </h2>
          {nextBill?.kind === "dated" ? (
            <>
              <p>
                <span
                  className={`urgency-badge urgency-${nextBill.bill.urgency}`}
                >
                  {urgencyLabels[nextBill.bill.urgency]}
                </span>{" "}
                {nextBill.bill.summary.liability.party}
                {nextBill.bill.dueDate && (
                  <>
                    {" · "}
                    <time dateTime={nextBill.bill.dueDate}>
                      {historyDate(nextBill.bill.dueDate)}
                    </time>
                  </>
                )}
              </p>
              <p>
                Sisa cicilan terkait{" "}
                <Nominal value={nextBill.bill.installmentRemaining} />
              </p>
              <Link
                className="text-link"
                to={`/tagihan/${nextBill.bill.summary.liability.id}`}
              >
                Lihat detail <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </>
          ) : nextBill?.kind === "noDue" ? (
            <>
              <p>
                Utang tanpa tempo <Nominal value={nextBill.total} />
              </p>
              <Link
                className="text-link"
                to="/tagihan"
                state={{ billsTab: "active" }}
              >
                Lihat semua tagihan <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </>
          ) : nextBill?.kind === "noDueUnavailable" ? (
            <>
              <p>Utang tanpa tempo: nominal tidak tersedia</p>
              <Link
                className="text-link"
                to="/tagihan"
                state={{ billsTab: "active" }}
              >
                Lihat semua tagihan <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </>
          ) : (
            <p>Tidak ada tagihan aktif.</p>
          )}
        </section>
        <section className="panel quick-panel" aria-labelledby="emas-title">
          <h2 id="emas-title">
            <Coins size={20} aria-hidden="true" /> Tabungan emas
          </h2>
          {state.status === "loading" ? (
            <p>Memuat emas…</p>
          ) : state.status === "error" || gold === null ? (
            <p>Saldo emas belum dapat ditampilkan.</p>
          ) : gold ? (
            <>
              <p>
                Total berat <GoldWeight units={gold.total} />
              </p>
              {valuation ? (
                <>
                  {valuation.totalEstimate !== null && (
                    <p>
                      Estimasi buyback{" "}
                      <Nominal value={valuation.totalEstimate} />
                    </p>
                  )}
                  {valuation.totalEstimate === null &&
                    valuation.heldBrandCount > 0 && (
                      <p>
                        {goldEstimateUnavailable(valuation)
                          ? "Estimasi tidak tersedia."
                          : "Belum ada harga."}
                      </p>
                    )}
                  <GoldEstimateNote valuation={valuation} today={today} />
                </>
              ) : (
                <p>Valuasi emas belum dapat dihitung.</p>
              )}
            </>
          ) : (
            <p>Mulai mencatat untuk melihat emas.</p>
          )}
          <Link className="text-link" to="/emas">
            Lihat emas <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section>
        <section
          className="panel quick-panel"
          aria-labelledby="transaksi-title"
        >
          <h2 id="transaksi-title">Transaksi terbaru</h2>
          {profile?.settings ? (
            <>
              <p>Arus kas bersih bulan ini</p>
              <Nominal value={net} signed />
              <CashRows profile={profile} limit={5} />
              {profile.transactions.length > 0 && (
                <Link className="text-link" to="/riwayat">
                  Lihat semua transaksi
                </Link>
              )}
            </>
          ) : (
            <p>Belum ada transaksi.</p>
          )}
        </section>
      </div>
    </>
  );
}

export function SettingsPage() {
  const { theme, setTheme } = usePreferences();

  return (
    <>
      <PageTitle title="Pengaturan" />
      <AccountsPanel />
      <section className="panel max-w-[560px]" aria-labelledby="tampilan-title">
        <h2 id="tampilan-title">Tampilan</h2>
        <label className="theme-label" htmlFor="tema">
          Tema
        </label>
        <select
          id="tema"
          className="control"
          value={theme}
          onChange={(event) => setTheme(event.target.value as Theme)}
        >
          <option value="system">Ikuti sistem</option>
          <option value="light">Terang</option>
          <option value="dark">Gelap</option>
        </select>
      </section>
    </>
  );
}

export function EmptyPage({ title }: { title: string }) {
  return (
    <>
      <PageTitle title={title} />
      <div className="panel max-w-[560px]">
        <p>
          {title === "Halaman tidak ditemukan"
            ? "Periksa alamat halaman atau kembali ke Beranda."
            : "Halaman ini sedang disiapkan."}
        </p>
        <Link className="text-link" to="/">
          Kembali ke Beranda
        </Link>
      </div>
    </>
  );
}
