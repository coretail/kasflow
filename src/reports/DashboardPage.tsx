import {
  ArrowRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Coins,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useProfile } from "../accounts/profile-context";
import {
  moveReportPeriod,
  reportPeriod,
  type PeriodKind,
  type ReportPeriod,
} from "../domain/calendar";
import { GoldEstimateNote } from "../gold/GoldPortfolio";
import { GoldWeight } from "../gold/holdings";
import { useGoldValuation } from "../gold/useGoldValuation";
import { goldEstimateUnavailable, type GoldValuation } from "../gold/valuation";
import {
  historyDate,
  historyEntries,
  historyKinds,
  type HistoryEntry,
} from "../history/history";
import { urgencyLabels, type NextBill } from "../liabilities/due-dates";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import { usePreferences } from "../preferences/preferences";
import { useJakartaToday } from "../useJakartaToday";
import {
  bucketFullLabel,
  bucketTickLabel,
  chartAxisFormatter,
  percentText,
  periodKindLabels,
  periodLabel,
} from "./dashboard";
import { nextBillSummary } from "./next-bill";
import {
  reportSummary,
  type ReportBucket,
  type ReportCategory,
  type ReportCashFlow,
  type ReportSummary,
} from "./report";

interface PeriodView {
  kind: PeriodKind;
  period: ReportPeriod;
  following: boolean;
}

type GoldState = ReturnType<typeof useGoldValuation>;

type NextBillState = NextBill | { kind: "unavailable" };

function DashboardLoading() {
  return (
    <section
      className="panel dashboard-loading"
      aria-busy="true"
      aria-label="Memuat Beranda"
    >
      <p role="status">Memuat Beranda…</p>
      <div className="skeleton-line" aria-hidden="true" />
      <div className="skeleton-line short" aria-hidden="true" />
    </section>
  );
}

function DashboardError({ onRetry }: { onRetry: () => void }) {
  return (
    <section className="panel">
      <h2>Beranda belum dapat dimuat</h2>
      <p>Data yang tersimpan tidak diubah. Coba buka kembali ringkasan.</p>
      <div className="account-actions">
        <button className="control" type="button" onClick={onRetry}>
          Muat ulang Beranda
        </button>
      </div>
    </section>
  );
}

function DashboardOnboarding() {
  return (
    <section className="panel balance-panel" aria-labelledby="saldo-title">
      <h2 id="saldo-title">Saldo aktual</h2>
      <div className="balance-value">
        <Nominal value={null} />
      </div>
      <p>Tambahkan rekening untuk melihat saldo.</p>
      <Link className="primary-action" to="/mulai">
        Mulai mencatat <ArrowRight size={18} aria-hidden="true" />
      </Link>
    </section>
  );
}

function BalancePanel({ summary }: { summary: ReportSummary | null }) {
  const { hideAmounts } = usePreferences();
  const balance = summary?.today.actualBalance ?? null;
  return (
    <section className="panel balance-panel" aria-labelledby="saldo-title">
      <h2 id="saldo-title">Saldo aktual</h2>
      <div className="balance-value">
        <Nominal value={balance} />
      </div>
      {summary ? (
        <dl className="balance-details">
          <div>
            <dt>Kewajiban aktif</dt>
            <dd>
              <Nominal value={summary.today.activeObligations} />
            </dd>
          </div>
          <div>
            <dt>
              Saldo setelah kewajiban{" "}
              <span className="simulation-tag">simulasi</span>
            </dt>
            <dd>
              <Nominal value={summary.today.balanceAfterObligations} />
            </dd>
          </div>
        </dl>
      ) : (
        <p>Ringkasan saldo belum dapat dihitung.</p>
      )}
      <p className="report-footnote">
        Saldo setelah kewajiban adalah simulasi jika semua kewajiban dilunasi
        sekarang.
      </p>
      {!hideAmounts && balance !== null && balance < 0 && (
        <p>Saldo keseluruhan negatif.</p>
      )}
    </section>
  );
}

function GoldPanel({ gold }: { gold: GoldState }) {
  const holdings = gold.holdings;
  const valuation = gold.valuation;
  return (
    <section className="panel quick-panel" aria-labelledby="emas-title">
      <h2 id="emas-title">
        <Coins size={20} aria-hidden="true" /> Tabungan emas
      </h2>
      {holdings === undefined ? (
        <p>Memuat emas…</p>
      ) : holdings === null ? (
        <p>Saldo emas belum dapat ditampilkan.</p>
      ) : (
        <>
          <p>
            Total berat <GoldWeight units={holdings.total} />
          </p>
          {holdings.total === 0 ? (
            <p>Belum ada emas.</p>
          ) : valuation ? (
            <GoldEstimate valuation={valuation} today={gold.today} />
          ) : (
            <p>Valuasi emas belum dapat dihitung.</p>
          )}
        </>
      )}
      <Link className="text-link" to="/emas">
        Lihat emas <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </section>
  );
}

function GoldEstimate({
  valuation,
  today,
}: {
  valuation: GoldValuation;
  today: string;
}) {
  return (
    <>
      {valuation.totalEstimate !== null ? (
        <p>
          Estimasi buyback <Nominal value={valuation.totalEstimate} />
        </p>
      ) : valuation.heldBrandCount > 0 ? (
        <p>
          {goldEstimateUnavailable(valuation)
            ? "Estimasi tidak tersedia."
            : "Belum ada harga."}
        </p>
      ) : null}
      <GoldEstimateNote valuation={valuation} today={today} />
      {valuation.totalEstimate !== null && (
        <p className="report-footnote">
          Estimasi emas terpisah dari saldo kas.
        </p>
      )}
    </>
  );
}

function NextBillPanel({ nextBill }: { nextBill: NextBillState | undefined }) {
  return (
    <section className="panel quick-panel" aria-labelledby="tagihan-title">
      <h2 id="tagihan-title">
        <CalendarClock size={20} aria-hidden="true" /> Tagihan berikutnya
      </h2>
      {!nextBill ? (
        <p>Tagihan berikutnya belum dapat dihitung.</p>
      ) : nextBill.kind === "dated" ? (
        <>
          <p>
            <span className={`urgency-badge urgency-${nextBill.bill.urgency}`}>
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
      ) : nextBill.kind === "noDue" ? (
        <p>
          Utang tanpa tempo <Nominal value={nextBill.total} /> ({nextBill.count}{" "}
          tagihan)
        </p>
      ) : nextBill.kind === "noDueUnavailable" ? (
        <p>Utang tanpa tempo: nominal tidak tersedia.</p>
      ) : nextBill.kind === "unavailable" ? (
        <p>Tagihan berikutnya belum dapat dihitung.</p>
      ) : (
        <p>Tidak ada tagihan aktif.</p>
      )}
      <Link className="text-link" to="/tagihan" state={{ billsTab: "active" }}>
        Lihat semua tagihan <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </section>
  );
}

function RecentPanel({ entries }: { entries: readonly HistoryEntry[] }) {
  return (
    <section className="panel quick-panel" aria-labelledby="transaksi-title">
      <h2 id="transaksi-title">Transaksi terbaru</h2>
      {entries.length === 0 ? (
        <p>Belum ada transaksi.</p>
      ) : (
        <ul className="cash-ledger">
          {entries.map((entry) => (
            <li key={entry.id}>
              <Link to={`/riwayat/${entry.id}`} className="cash-row">
                <span>
                  <strong>{entry.title}</strong>
                  <small>
                    {historyKinds[entry.kind]}
                    {" · "}
                    <time dateTime={entry.date}>{historyDate(entry.date)}</time>
                  </small>
                </span>
                <span>
                  <Nominal
                    value={entry.amount}
                    signed={entry.cash && entry.kind !== "transfer"}
                  />
                  {entry.kind === "transfer" && (
                    <small className="cash-row-fee">
                      Biaya <Nominal value={entry.fee} />
                    </small>
                  )}
                  {!entry.cash && <small>Tanpa arus kas</small>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link className="text-link" to="/riwayat">
        Lihat semua <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </section>
  );
}

function PeriodControls({
  view,
  today,
  onKind,
  onMove,
  onCurrent,
}: {
  view: PeriodView;
  today: string;
  onKind: (kind: PeriodKind) => void;
  onMove: (direction: -1 | 1) => void;
  onCurrent: () => void;
}) {
  const current = reportPeriod(view.kind, today);
  const atCurrent =
    view.period.start === current.start && view.period.end === current.end;
  return (
    <div className="period-controls">
      <div className="period-kinds" role="group" aria-label="Jenis periode">
        {(Object.keys(periodKindLabels) as PeriodKind[]).map((kind) => (
          <button
            key={kind}
            className="control period-kind"
            type="button"
            aria-pressed={kind === view.kind}
            onClick={() => onKind(kind)}
          >
            {periodKindLabels[kind]}
          </button>
        ))}
      </div>
      <div className="period-nav" role="group" aria-label="Navigasi periode">
        <button
          className="control period-step"
          type="button"
          onClick={() => onMove(-1)}
        >
          <ChevronLeft size={18} aria-hidden="true" /> Sebelumnya
        </button>
        <p className="period-title" aria-live="polite">
          <time dateTime={view.period.start}>{periodLabel(view.period)}</time>
        </p>
        <button
          className="control period-step"
          type="button"
          onClick={() => onMove(1)}
        >
          Berikutnya <ChevronRight size={18} aria-hidden="true" />
        </button>
        <button
          className="control"
          type="button"
          onClick={onCurrent}
          disabled={atCurrent}
        >
          Kini
        </button>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  signed = false,
}: {
  label: string;
  value: number | null;
  signed?: boolean;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <Nominal value={value} signed={signed} />
      </dd>
    </div>
  );
}

function CashFlowTooltip({
  active,
  payload,
  period,
}: {
  active?: boolean;
  payload?: readonly { payload?: ReportBucket }[];
  period: ReportPeriod;
}) {
  const row = active ? payload?.[0]?.payload : undefined;
  if (!row) return null;
  return (
    <div className="report-chart-tooltip" role="status" aria-live="assertive">
      <strong>
        <time dateTime={row.date}>{bucketFullLabel(period, row.date)}</time>
      </strong>
      <p>
        Uang masuk <Nominal value={row.inflow} />
      </p>
      <p>
        Uang keluar <Nominal value={row.outflow} />
      </p>
      <p>
        Arus kas bersih <Nominal value={row.net} signed />
      </p>
    </div>
  );
}

function CashFlowChart({
  buckets,
  period,
}: {
  buckets: readonly ReportBucket[];
  period: ReportPeriod;
}) {
  const { hideAmounts } = usePreferences();
  const chartTitleId = useId();
  const tableId = useId();
  const [showTable, setShowTable] = useState(false);
  const axisMax = useMemo(
    () =>
      buckets.reduce(
        (maximum, row) => Math.max(maximum, row.inflow, row.outflow),
        0,
      ),
    [buckets],
  );
  const axisTick = useMemo(() => chartAxisFormatter(axisMax), [axisMax]);
  const chartTitle = `Grafik uang masuk dan keluar ${periodLabel(period)}`;
  const chartDesc =
    period.kind === "yearly"
      ? `Batang berpasangan untuk uang masuk dan uang keluar per bulan pada ${periodLabel(period)}. Setiap agregat berlabel nama bulan dan tahun. Gunakan panah kiri dan kanan pada grafik atau buka tabel untuk membaca semua nilai.`
      : `Batang berpasangan untuk uang masuk dan uang keluar per tanggal pada ${periodLabel(period)}. Gunakan panah kiri dan kanan pada grafik atau buka tabel untuk membaca semua nilai.`;
  const periodColumn = period.kind === "yearly" ? "Bulan" : "Tanggal";

  if (hideAmounts) {
    return <p>Grafik dan tabel laporan disembunyikan dalam mode privat.</p>;
  }

  return (
    <section className="report-chart-section" aria-labelledby={chartTitleId}>
      <div className="report-chart-head">
        <h3 id={chartTitleId}>Grafik uang masuk dan keluar</h3>
        <button
          className="control"
          type="button"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((current) => !current)}
        >
          {showTable ? "Sembunyikan tabel" : "Lihat tabel"}
        </button>
      </div>
      <div className="report-chart" role="group" aria-labelledby={chartTitleId}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart
            data={buckets as ReportBucket[]}
            title={chartTitle}
            desc={chartDesc}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            barGap={2}
            barCategoryGap="20%"
          >
            <CartesianGrid
              stroke="var(--border)"
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => bucketTickLabel(period, value)}
              minTickGap={28}
              interval="preserveStartEnd"
              stroke="var(--muted)"
              tick={{ fill: "var(--muted)", fontSize: 12 }}
            />
            <YAxis
              domain={[0, "auto"]}
              allowDecimals={false}
              tickFormatter={axisTick}
              width={72}
              stroke="var(--muted)"
              tick={{ fill: "var(--muted)", fontSize: 12 }}
            />
            <Tooltip
              content={<CashFlowTooltip period={period} />}
              cursor={{ fill: "var(--selected)" }}
            />
            <Legend wrapperStyle={{ fontSize: 14 }} />
            <Bar
              dataKey="inflow"
              name="Uang masuk"
              fill="var(--action)"
              legendType="square"
              isAnimationActive={false}
            />
            <Bar
              dataKey="outflow"
              name="Uang keluar"
              fill="var(--danger)"
              legendType="triangle"
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="report-footnote">
        Sumbu nilai dimulai dari nol. Legenda memakai simbol kotak untuk uang
        masuk dan segitiga untuk uang keluar.
      </p>
      {showTable && (
        <div className="report-table-wrap">
          <table id={tableId} className="report-table">
            <caption>
              Rincian {periodLabel(period)} · {historyDate(period.start)} –{" "}
              {historyDate(period.end)}
            </caption>
            <thead>
              <tr>
                <th scope="col">{periodColumn}</th>
                <th scope="col">Uang masuk</th>
                <th scope="col">Uang keluar</th>
                <th scope="col">Arus kas bersih</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((row) => (
                <tr key={row.date}>
                  <th scope="row">
                    <time dateTime={row.date}>
                      {bucketFullLabel(period, row.date)}
                    </time>
                  </th>
                  <td>
                    <Nominal value={row.inflow} />
                  </td>
                  <td>
                    <Nominal value={row.outflow} />
                  </td>
                  <td>
                    <Nominal value={row.net} signed />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Percent({ value }: { value: number }) {
  const { hideAmounts } = usePreferences();
  if (hideAmounts) {
    return (
      <span className="nominal">
        <span aria-hidden="true">••••</span>
        <span className="sr-only">Persentase disembunyikan</span>
      </span>
    );
  }
  return <span className="nominal">({percentText(value)})</span>;
}

function CategoryList({
  categories,
  expense,
}: {
  categories: readonly ReportCategory[] | null;
  expense: number | null;
}) {
  return (
    <section
      className="report-categories-section"
      aria-labelledby="kategori-title"
    >
      <h3 id="kategori-title">Belanja per kategori</h3>
      <p className="report-footnote">
        Belanja termasuk biaya transfer. Pembayaran tagihan ada di pembiayaan.
      </p>
      {categories === null ? (
        <p>Rincian kategori tidak tersedia.</p>
      ) : categories.length === 0 || expense === 0 ? (
        <p>Belum ada belanja pada periode ini.</p>
      ) : (
        <ul className="report-categories">
          {categories.map((row) => (
            <li key={row.categoryId ?? "lainnya"} className="report-category">
              <span className="report-category-name">
                {row.name}
                {row.archived && " (arsip)"}
              </span>
              <span className="report-category-value">
                {row.percent !== null && <Percent value={row.percent} />}
                <Nominal value={row.amount} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PeriodReport({
  summary,
  cashFlow,
  view,
  today,
  onKind,
  onMove,
  onCurrent,
}: {
  summary: ReportSummary;
  cashFlow: ReportCashFlow | null;
  view: PeriodView;
  today: string;
  onKind: (kind: PeriodKind) => void;
  onMove: (direction: -1 | 1) => void;
  onCurrent: () => void;
}) {
  const { buckets, bills, categories } = summary.period;
  const zeroFlow =
    cashFlow !== null && cashFlow.inflow === 0 && cashFlow.outflow === 0;

  return (
    <section className="panel report-panel" aria-labelledby="laporan-title">
      <h2 id="laporan-title">Laporan</h2>
      <PeriodControls
        view={view}
        today={today}
        onKind={onKind}
        onMove={onMove}
        onCurrent={onCurrent}
      />
      {cashFlow ? (
        <>
          <dl className="report-metrics report-primary">
            <Metric label="Uang masuk" value={cashFlow.inflow} />
            <Metric label="Uang keluar" value={cashFlow.outflow} />
            <Metric label="Arus kas bersih" value={cashFlow.net} signed />
          </dl>
          {zeroFlow && <p>Tidak ada arus kas pada periode ini.</p>}
        </>
      ) : (
        <p>Arus kas periode tidak tersedia.</p>
      )}
      {buckets ? (
        <CashFlowChart buckets={buckets} period={view.period} />
      ) : (
        <p>Grafik periode tidak tersedia.</p>
      )}
      <dl className="report-metrics report-detail">
        {cashFlow && (
          <>
            <Metric label="Pendapatan" value={cashFlow.income} />
            <Metric label="Belanja" value={cashFlow.expense} />
            <Metric label="Pembiayaan masuk" value={cashFlow.financingIn} />
            <Metric label="Pembiayaan keluar" value={cashFlow.financingOut} />
            <Metric label="Investasi masuk" value={cashFlow.investmentIn} />
            <Metric label="Investasi keluar" value={cashFlow.investmentOut} />
          </>
        )}
        <Metric label="Tagihan periode" value={bills?.scheduled ?? null} />
        <Metric label="Sisa tagihan periode" value={bills?.remaining ?? null} />
      </dl>
      <CategoryList
        categories={categories}
        expense={cashFlow?.expense ?? null}
      />
    </section>
  );
}

export default function Dashboard() {
  const { state, retry } = useProfile();
  const today = useJakartaToday();
  const profile = state.status === "ready" ? state.profile : undefined;
  const gold = useGoldValuation(profile);
  const [view, setView] = useState<PeriodView>(() => ({
    kind: "monthly",
    period: reportPeriod("monthly", today),
    following: true,
  }));
  const currentPeriod = reportPeriod(view.kind, today);
  const activeView: PeriodView =
    view.following &&
    (view.period.start !== currentPeriod.start ||
      view.period.end !== currentPeriod.end)
      ? { ...view, period: currentPeriod }
      : view;

  const summary = useMemo(() => {
    if (!profile?.settings) return null;
    try {
      return reportSummary(profile, activeView.period, today);
    } catch {
      return null;
    }
  }, [profile, activeView.period, today]);

  const nextBill = useMemo<NextBillState | undefined>(() => {
    if (!profile) return undefined;
    try {
      return nextBillSummary(profile, today);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return { kind: "unavailable" };
    }
  }, [profile, today]);

  const recent = useMemo(
    () =>
      profile
        ? historyEntries(profile.transactions, profile.liabilities).slice(0, 5)
        : [],
    [profile],
  );

  function selectKind(kind: PeriodKind) {
    setView({ kind, period: reportPeriod(kind, today), following: true });
  }

  function move(direction: -1 | 1) {
    const next = moveReportPeriod(activeView.period, direction);
    const current = reportPeriod(activeView.kind, today);
    setView({
      ...activeView,
      period: next,
      following: next.start === current.start && next.end === current.end,
    });
  }

  function goCurrent() {
    setView({
      ...activeView,
      period: reportPeriod(activeView.kind, today),
      following: true,
    });
  }

  return (
    <>
      <PageTitle title="Beranda" />
      {state.status === "loading" ? (
        <DashboardLoading />
      ) : state.status === "error" ? (
        <DashboardError onRetry={retry} />
      ) : !profile?.settings ? (
        <DashboardOnboarding />
      ) : (
        <>
          <div className="dashboard-summary">
            <BalancePanel summary={summary} />
            <div className="summary-side">
              <GoldPanel gold={gold} />
              <NextBillPanel nextBill={nextBill} />
            </div>
          </div>
          <div className="dashboard-body">
            {summary ? (
              <PeriodReport
                summary={summary}
                cashFlow={summary.period.cashFlow}
                view={activeView}
                today={today}
                onKind={selectKind}
                onMove={move}
                onCurrent={goCurrent}
              />
            ) : (
              <section className="panel report-panel" aria-label="Laporan">
                <h2>Laporan</h2>
                <PeriodControls
                  view={activeView}
                  today={today}
                  onKind={selectKind}
                  onMove={move}
                  onCurrent={goCurrent}
                />
                <p>Laporan belum dapat dihitung.</p>
              </section>
            )}
            <RecentPanel entries={recent} />
          </div>
        </>
      )}
    </>
  );
}
