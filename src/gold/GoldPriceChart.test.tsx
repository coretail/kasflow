import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { GoldPricePoint } from "../domain/gold-prices";
import { hideAmountsKey } from "../preferences/preferences";
import PreferencesProvider from "../preferences/PreferencesProvider";
import GoldPriceChart from "./GoldPriceChart";
import type { GoldValuation } from "./valuation";

let points: GoldPricePoint[] = [];
vi.mock("./gold-price-context", () => ({
  useGoldPrices: () => ({
    state: {
      status: "ready",
      snapshot: { points, generatedAt: "2026-12-18T03:00:00.000Z" },
    },
    refreshStatus: "idle",
    refreshError: null,
    refresh: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  points = [];
});

function point(
  brand: "ANTAM" | "UBS" | "Galeri 24",
  publishedDate: string,
  buybackPerGram = 2_204_000,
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

function valuation(brands: string[]): GoldValuation {
  return {
    byBrand: new Map(
      brands.map((brand) => [brand, { brand, weightUnits: 10_000 } as never]),
    ),
  } as unknown as GoldValuation;
}

function show(today = "2026-12-18", brands = ["ANTAM"]) {
  return render(
    <PreferencesProvider>
      <GoldPriceChart valuation={valuation(brands)} today={today} />
    </PreferencesProvider>,
  );
}

it("shows an empty state and hides the fabricated curve when no point exists", () => {
  show();
  expect(
    screen.getByText("Belum ada riwayat harga 30 hari untuk ANTAM."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Lihat tabel" }),
  ).not.toBeInTheDocument();
});

it("shows a single point with the one-day note and an accessible table of gaps", () => {
  points = [point("ANTAM", "2026-12-18")];
  show();
  expect(
    screen.getByText("Riwayat baru tersedia satu hari."),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("img", { name: /Grafik harga ANTAM/ }),
  ).toBeInTheDocument();

  const toggle = screen.getByRole("button", { name: "Lihat tabel" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  const table = screen.getByRole("table");
  expect(table).toHaveTextContent("Riwayat harga ANTAM");
  expect(within(table).getAllByText("—").length).toBeGreaterThan(0);
  expect(within(table).getByText("Rp2.504.000")).toBeInTheDocument();
  expect(within(table).getByText("Rp2.204.000")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Sembunyikan tabel" }),
  ).toHaveAttribute("aria-expanded", "true");
});

it("switches brands and keeps the Jakarta calendar across a month boundary", () => {
  points = [
    point("ANTAM", "2025-12-31", 2_000_000),
    point("UBS", "2026-01-05", 2_100_000),
  ];
  show("2026-01-05", ["ANTAM", "UBS"]);
  expect(
    screen.getByText("Riwayat baru tersedia satu hari."),
  ).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Merek grafik"), {
    target: { value: "UBS" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Lihat tabel" }));
  const table = screen.getByRole("table");
  expect(table).toHaveTextContent(
    "Riwayat harga UBS · 7 Desember 2025 – 5 Januari 2026",
  );
  expect(within(table).getByText("Rp2.100.000")).toBeInTheDocument();
  expect(within(table).queryByText("Rp2.000.000")).not.toBeInTheDocument();
});

it("masks the chart, tooltip values and table in privacy mode", () => {
  localStorage.setItem(hideAmountsKey, "true");
  points = [point("ANTAM", "2026-12-18")];
  show();
  expect(
    screen.getByText("Grafik dan tabel harga disembunyikan dalam mode privat."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Lihat tabel" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Rp2.204.000")).not.toBeInTheDocument();
});
