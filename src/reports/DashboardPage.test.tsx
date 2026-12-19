import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { Profile } from "../accounts/accounts";
import type { ProfileState } from "../accounts/profile-context";
import type { GoldPricePoint } from "../domain/gold-prices";
import { hideAmountsKey } from "../preferences/preferences";
import PreferencesProvider from "../preferences/PreferencesProvider";
import DashboardPage from "./DashboardPage";
import {
  reportAccount,
  reportGoldOpening,
  reportGoldManualPrice,
  reportInstallment,
  reportLiability,
  reportPayment,
  reportProfile,
  reportRepayment,
} from "./fixtures/report-profile";

let state: ProfileState;
let today = "2026-12-15";
let goldPriceState:
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | {
      status: "ready";
      snapshot: { points: GoldPricePoint[]; generatedAt: string | null };
    } = { status: "ready", snapshot: { points: [], generatedAt: null } };
const retry = vi.fn();

vi.mock("../accounts/profile-context", () => ({
  useProfile: () => ({ state, repo: {}, retry }),
}));
vi.mock("../useJakartaToday", () => ({
  useJakartaToday: () => today,
}));
vi.mock("../gold/gold-price-context", () => ({
  useGoldPrices: () => ({
    state: goldPriceState,
    refreshStatus: "idle",
    refreshError: null,
    refresh: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  retry.mockClear();
  today = "2026-12-15";
  goldPriceState = {
    status: "ready",
    snapshot: { points: [], generatedAt: null },
  };
});

function point(
  brand: "ANTAM" | "UBS" | "Galeri 24",
  buybackPerGram: number,
  publishedDate = "2026-12-15",
): GoldPricePoint {
  return {
    brand,
    source: "Fixture sintetis",
    publishedDate,
    sellPerGram: buybackPerGram + 300_000,
    buybackPerGram,
    fetchedAt: `${publishedDate}T03:00:00.000Z`,
  };
}

function ui() {
  return (
    <PreferencesProvider>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </PreferencesProvider>
  );
}

function show() {
  return render(ui());
}

function scope(selector: string): HTMLElement {
  const element = document.querySelector(selector);
  if (!(element instanceof HTMLElement)) throw new Error(`Missing ${selector}`);
  return element;
}

function metricValue(container: HTMLElement, label: string): HTMLElement {
  const row = within(container).getByText(label).closest("div");
  if (!(row instanceof HTMLElement)) throw new Error(`Missing metric ${label}`);
  return row;
}

function ac09Profile(): Profile {
  const account = "00000000-0000-4000-8000-000000000501";
  const liability = "00000000-0000-4000-8000-000000000502";
  const installment = "00000000-0000-4000-8000-000000000503";
  const repayment = "00000000-0000-4000-8000-000000000504";
  const payment = "00000000-0000-4000-8000-000000000505";
  return reportProfile({
    accounts: [reportAccount(account, "BCA", "2026-12-01", 1_000_000)],
    transactions: [
      reportRepayment(repayment, account, liability, 400_000, "2026-12-20"),
    ],
    categories: [],
    liabilities: [
      reportLiability(liability, {
        kind: "paylater",
        origin: "new",
        party: "SPayLater",
        title: "Belanja",
        recordedDate: "2026-12-01",
        totalDue: 400_000,
        term: 1,
        firstDueDate: "2027-01-05",
      }),
    ],
    installments: [
      reportInstallment(installment, liability, 1, "2027-01-05", 400_000),
    ],
    payments: [reportPayment(payment, liability, repayment, "2026-12-20")],
  });
}

it("reconciles the spec example with the report selectors and Riwayat order", () => {
  state = { status: "ready", profile: reportProfile() };
  show();

  const balance = screen.getByRole("region", { name: "Saldo aktual" });
  expect(balance).toHaveTextContent("Rp6.100.000");
  expect(balance).toHaveTextContent("Rp800.000");
  expect(balance).toHaveTextContent("Rp5.300.000");
  expect(balance).toHaveTextContent("simulasi");

  const report = screen.getByRole("region", { name: "Laporan" });
  expect(report).toHaveTextContent("Desember 2026");
  const primary = scope(".report-primary");
  expect(metricValue(primary, "Uang masuk")).toHaveTextContent("Rp5.000.000");
  expect(metricValue(primary, "Uang keluar")).toHaveTextContent("Rp900.000");
  expect(metricValue(primary, "Arus kas bersih")).toHaveTextContent(
    "+Rp4.100.000",
  );
  const detail = scope(".report-detail");
  expect(metricValue(detail, "Pendapatan")).toHaveTextContent("Rp5.000.000");
  expect(metricValue(detail, "Belanja")).toHaveTextContent("Rp500.000");
  expect(metricValue(detail, "Pembiayaan keluar")).toHaveTextContent(
    "Rp400.000",
  );
  expect(metricValue(detail, "Tagihan periode")).toHaveTextContent("Rp400.000");
  expect(metricValue(detail, "Sisa tagihan periode")).toHaveTextContent("Rp0");

  const categories = scope(".report-categories-section");
  expect(categories).toHaveTextContent("Makanan & minuman");
  expect(categories).toHaveTextContent("(100%)");
  expect(categories).toHaveTextContent("Rp500.000");
  expect(categories).toHaveTextContent(
    "Belanja termasuk biaya transfer. Pembayaran tagihan ada di pembiayaan.",
  );

  const recent = screen.getByRole("region", { name: "Transaksi terbaru" });
  expect(recent).toHaveTextContent("Pembayaran tagihan");
  expect(recent).toHaveTextContent("-Rp400.000");
  expect(recent).toHaveTextContent("Belanja");
  expect(recent).toHaveTextContent("-Rp500.000");
  expect(recent).toHaveTextContent("Gaji");
  expect(recent).toHaveTextContent("+Rp5.000.000");
  expect(within(recent).getAllByRole("link").length).toBeLessThanOrEqual(6);
});

it("changes only the report when moving periods and returns to Kini", () => {
  state = { status: "ready", profile: reportProfile() };
  show();
  const balance = screen.getByRole("region", { name: "Saldo aktual" });
  const recent = screen.getByRole("region", { name: "Transaksi terbaru" });

  fireEvent.click(screen.getByRole("button", { name: "Berikutnya" }));

  const report = screen.getByRole("region", { name: "Laporan" });
  expect(report).toHaveTextContent("Januari 2027");
  expect(report).toHaveTextContent("Belum ada belanja pada periode ini.");
  expect(
    metricValue(scope(".report-detail"), "Tagihan periode"),
  ).toHaveTextContent("Rp400.000");
  expect(
    metricValue(scope(".report-detail"), "Sisa tagihan periode"),
  ).toHaveTextContent("Rp400.000");
  expect(balance).toHaveTextContent("Rp6.100.000");
  expect(recent).toHaveTextContent("-Rp400.000");

  fireEvent.click(screen.getByRole("button", { name: "Kini" }));
  expect(screen.getByRole("region", { name: "Laporan" })).toHaveTextContent(
    "Desember 2026",
  );
  expect(screen.getByRole("region", { name: "Laporan" })).toHaveTextContent(
    "Makanan & minuman",
  );
});

it("AC09 keeps December cash out, the January schedule, and today unchanged", () => {
  today = "2026-12-31";
  state = { status: "ready", profile: ac09Profile() };
  show();

  const balance = screen.getByRole("region", { name: "Saldo aktual" });
  expect(balance).toHaveTextContent("Rp600.000");
  const december = screen.getByRole("region", { name: "Laporan" });
  expect(december).toHaveTextContent("Desember 2026");
  expect(
    metricValue(scope(".report-primary"), "Uang keluar"),
  ).toHaveTextContent("Rp400.000");
  expect(
    metricValue(scope(".report-primary"), "Arus kas bersih"),
  ).toHaveTextContent("-Rp400.000");
  expect(
    metricValue(scope(".report-detail"), "Tagihan periode"),
  ).toHaveTextContent("Rp0");

  fireEvent.click(screen.getByRole("button", { name: "Berikutnya" }));
  const january = screen.getByRole("region", { name: "Laporan" });
  expect(january).toHaveTextContent("Januari 2027");
  expect(
    metricValue(scope(".report-primary"), "Uang keluar"),
  ).toHaveTextContent("Rp0");
  expect(
    metricValue(scope(".report-primary"), "Arus kas bersih"),
  ).toHaveTextContent("Rp0");
  expect(
    metricValue(scope(".report-detail"), "Tagihan periode"),
  ).toHaveTextContent("Rp400.000");
  expect(
    metricValue(scope(".report-detail"), "Sisa tagihan periode"),
  ).toHaveTextContent("Rp0");
  expect(balance).toHaveTextContent("Rp600.000");
  expect(
    screen.getByRole("region", { name: "Transaksi terbaru" }),
  ).toHaveTextContent("Pembayaran tagihan");

  fireEvent.click(screen.getByRole("button", { name: "Kini" }));
  expect(screen.getByRole("region", { name: "Laporan" })).toHaveTextContent(
    "Desember 2026",
  );
  expect(balance).toHaveTextContent("Rp600.000");
});

it("uses the report today cutoff for obligations and the next bill", () => {
  today = "2026-12-04";
  state = { status: "ready", profile: reportProfile({}, today) };
  show();

  const balance = screen.getByRole("region", { name: "Saldo aktual" });
  expect(balance).toHaveTextContent("Rp6.500.000");
  expect(balance).toHaveTextContent("Rp1.200.000");
  expect(balance).toHaveTextContent("Rp5.300.000");

  const nextBill = screen.getByRole("region", { name: "Tagihan berikutnya" });
  expect(nextBill).toHaveTextContent("5 Desember 2026");
  expect(nextBill).toHaveTextContent("Segera");
  expect(nextBill).toHaveTextContent("Rp400.000");
  expect(nextBill).not.toHaveTextContent("5 Januari 2027");
});

it("labels yearly chart rows by month and year and keeps full dates for monthly rows", () => {
  state = { status: "ready", profile: reportProfile() };
  show();

  fireEvent.click(screen.getByRole("button", { name: "Tahunan" }));
  const report = screen.getByRole("region", { name: "Laporan" });
  expect(report).toHaveTextContent("2026");
  fireEvent.click(screen.getByRole("button", { name: "Lihat tabel" }));

  const yearlyTable = screen.getByRole("table");
  expect(
    within(yearlyTable).getByRole("columnheader", { name: "Bulan" }),
  ).toBeInTheDocument();
  expect(yearlyTable).toHaveTextContent("Januari 2026");
  expect(yearlyTable).toHaveTextContent("Desember 2026");
  expect(
    within(yearlyTable).queryByText("1 Desember 2026"),
  ).not.toBeInTheDocument();
  expect(within(yearlyTable).getAllByRole("row")).toHaveLength(13);

  fireEvent.click(screen.getByRole("button", { name: "Bulanan" }));
  if (!screen.queryByRole("table")) {
    fireEvent.click(screen.getByRole("button", { name: "Lihat tabel" }));
  }
  const monthlyTable = screen.getByRole("table");
  expect(
    within(monthlyTable).getByRole("columnheader", { name: "Tanggal" }),
  ).toBeInTheDocument();
  expect(monthlyTable).toHaveTextContent("1 Desember 2026");
  expect(monthlyTable).toHaveTextContent("31 Desember 2026");
});

it("restores following after navigating back to the current period and keeps intentional periods fixed", () => {
  today = "2026-12-31";
  state = { status: "ready", profile: reportProfile({}, today) };
  const view = show();
  const report = () => screen.getByRole("region", { name: "Laporan" });
  expect(report()).toHaveTextContent("Desember 2026");

  fireEvent.click(screen.getByRole("button", { name: "Sebelumnya" }));
  expect(report()).toHaveTextContent("November 2026");

  today = "2027-01-01";
  view.rerender(ui());
  expect(report()).toHaveTextContent("November 2026");

  fireEvent.click(screen.getByRole("button", { name: "Berikutnya" }));
  expect(report()).toHaveTextContent("Desember 2026");
  fireEvent.click(screen.getByRole("button", { name: "Berikutnya" }));
  expect(report()).toHaveTextContent("Januari 2027");

  today = "2027-02-01";
  view.rerender(ui());
  expect(report()).toHaveTextContent("Februari 2027");

  fireEvent.click(screen.getByRole("button", { name: "Berikutnya" }));
  expect(report()).toHaveTextContent("Maret 2027");
  today = "2027-04-01";
  view.rerender(ui());
  expect(report()).toHaveTextContent("Maret 2027");
});

it("does not show fake zeros while loading and offers a retry after an error", () => {
  state = { status: "loading" };
  const view = show();
  expect(screen.getByText("Memuat Beranda…")).toBeInTheDocument();
  expect(screen.queryByText("Rp0")).not.toBeInTheDocument();
  view.unmount();

  state = { status: "error", error: { message: "gagal" } as never };
  show();
  expect(screen.getByText("Beranda belum dapat dimuat")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Muat ulang Beranda" }));
  expect(retry).toHaveBeenCalledTimes(1);
});

it("keeps the onboarding flow when no profile settings exist", () => {
  state = {
    status: "ready",
    profile: { ...reportProfile(), settings: undefined } as unknown as Profile,
  };
  show();
  expect(
    screen.getByText("Tambahkan rekening untuk melihat saldo."),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Mulai mencatat/ })).toHaveAttribute(
    "href",
    "/mulai",
  );
});

it("switches gold price sources and labels partial coverage", () => {
  state = {
    status: "ready",
    profile: reportProfile({
      goldOpenings: [
        reportGoldOpening(
          "00000000-0000-4000-8000-000000000b01",
          "ANTAM",
          10_000,
          2_000_000,
        ),
        reportGoldOpening(
          "00000000-0000-4000-8000-000000000b02",
          "UBS",
          10_000,
          2_000_000,
        ),
      ],
      goldManualPrices: [
        reportGoldManualPrice(
          "00000000-0000-4000-8000-000000000b03",
          "ANTAM",
          "2026-12-15",
          2_100_000,
        ),
      ],
    }),
  };
  const view = show();
  expect(screen.getAllByText("Rp2.100.000").length).toBeGreaterThan(0);
  expect(
    screen.getByText("Estimasi parsial · 1 dari 2 merek"),
  ).toBeInTheDocument();
  expect(screen.getByText("Belum tercakup: UBS.")).toBeInTheDocument();

  goldPriceState = {
    status: "ready",
    snapshot: {
      points: [point("ANTAM", 2_204_000), point("UBS", 2_150_000)],
      generatedAt: "2026-12-15T03:00:00.000Z",
    },
  };
  view.rerender(ui());
  expect(screen.getAllByText("Rp4.354.000").length).toBeGreaterThan(0);
  expect(
    screen.queryByText("Estimasi parsial · 1 dari 2 merek"),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Belum tercakup: UBS.")).not.toBeInTheDocument();
});

it("masks results, percentages, grams, charts, and tables in privacy mode", () => {
  localStorage.setItem(hideAmountsKey, "true");
  state = {
    status: "ready",
    profile: reportProfile({
      goldOpenings: [
        reportGoldOpening(
          "00000000-0000-4000-8000-000000000c01",
          "ANTAM",
          10_000,
          2_000_000,
        ),
      ],
    }),
  };
  goldPriceState = {
    status: "ready",
    snapshot: {
      points: [point("ANTAM", 2_204_000)],
      generatedAt: "2026-12-15T03:00:00.000Z",
    },
  };
  show();
  expect(screen.queryByText("Rp6.100.000")).not.toBeInTheDocument();
  expect(screen.queryByText("Rp2.204.000")).not.toBeInTheDocument();
  expect(screen.queryByText("(100%)")).not.toBeInTheDocument();
  expect(screen.queryByText("5,0000 g")).not.toBeInTheDocument();
  expect(
    screen.getByText(
      "Grafik dan tabel laporan disembunyikan dalam mode privat.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Lihat tabel" }),
  ).not.toBeInTheDocument();
  expect(screen.getAllByText("Nominal disembunyikan").length).toBeGreaterThan(
    0,
  );
  expect(
    screen.getAllByText("Persentase disembunyikan").length,
  ).toBeGreaterThan(0);
  expect(screen.getAllByText("Berat disembunyikan").length).toBeGreaterThan(0);
});

it("isolates overflowing balances as unavailable instead of zero", () => {
  const max = Number.MAX_SAFE_INTEGER;
  state = {
    status: "ready",
    profile: reportProfile({
      accounts: [
        reportAccount(
          "00000000-0000-4000-8000-000000000d01",
          "A",
          "2026-12-01",
          max,
        ),
        reportAccount(
          "00000000-0000-4000-8000-000000000d02",
          "B",
          "2026-12-01",
          max,
        ),
      ],
      transactions: [],
      categories: [],
      liabilities: [],
      installments: [],
      payments: [],
    }),
  };
  show();
  const balance = screen.getByRole("region", { name: "Saldo aktual" });
  expect(balance).toHaveTextContent("Belum tersedia");
  const balanceValue = scope(".balance-value");
  expect(balanceValue).toHaveTextContent("Belum tersedia");
  expect(balanceValue).not.toHaveTextContent("Rp0");
});
