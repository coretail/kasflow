import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { Profile } from "./accounts/accounts";
import type { ProfileState } from "./accounts/profile-context";
import type { GoldPricePoint } from "./domain/gold-prices";
import { HomePage } from "./pages";
import { hideAmountsKey } from "./preferences/preferences";
import PreferencesProvider from "./preferences/PreferencesProvider";
import GoldPage from "./gold/GoldPage";

let state: ProfileState;
const repo = {};
let goldPriceState:
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | {
      status: "ready";
      snapshot: { points: GoldPricePoint[]; generatedAt: string | null };
    } = { status: "ready", snapshot: { points: [], generatedAt: null } };
const refresh = vi.fn(async () => ({ status: "updated" }));

vi.mock("./accounts/profile-context", () => ({
  useProfile: () => ({ state, repo }),
}));
vi.mock("./useJakartaToday", () => ({
  useJakartaToday: () => "2026-12-18",
}));
vi.mock("./gold/gold-price-context", () => ({
  useGoldPrices: () => ({
    state: goldPriceState,
    refreshStatus: "idle",
    refreshError: null,
    refresh,
  }),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  goldPriceState = {
    status: "ready",
    snapshot: { points: [], generatedAt: null },
  };
  refresh.mockClear();
});

const settings = {
  id: "settings",
  createdAt: "2026-12-01T03:00:00.000Z",
  updatedAt: "2026-12-01T03:00:00.000Z",
  revision: 1,
  scope: "local",
  startDate: "2026-12-01",
  currency: "IDR",
  timeZone: "Asia/Jakarta",
  schemaVersion: 1,
} as const;

function buy(id: string, brand: string, weightUnits: number, price: number) {
  return {
    id,
    createdAt: "2026-12-01T03:00:00.000Z",
    updatedAt: "2026-12-01T03:00:00.000Z",
    revision: 1,
    kind: "gold_buy" as const,
    accountId: "account",
    amount: (weightUnits * price) / 10_000,
    date: "2026-12-01",
    title: `Beli emas ${brand}`,
    notes: null,
    fee: 0,
    categoryId: null,
    destinationId: null,
    liabilityId: null,
    gold: { brand, weightUnits, pricePerGram: price },
  };
}

function point(
  brand: "ANTAM" | "UBS" | "Galeri 24",
  buybackPerGram: number,
): GoldPricePoint {
  return {
    brand,
    source: "Fixture sintetis",
    publishedDate: "2026-12-18",
    sellPerGram: buybackPerGram + 300_000,
    buybackPerGram,
    fetchedAt: "2026-12-18T03:00:00.000Z",
  };
}

function profile(
  transactions: unknown[],
  openings: unknown[] = [],
  manual: unknown[] = [],
): Profile {
  return {
    settings,
    accounts: [],
    categories: [],
    transactions,
    liabilities: [],
    installments: [],
    payments: [],
    goldOpenings: openings,
    goldManualPrices: manual,
    balances: { total: 0, byAccount: new Map() },
  } as unknown as Profile;
}

function showHome() {
  return render(
    <PreferencesProvider>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
}

function showGold() {
  return render(
    <PreferencesProvider>
      <MemoryRouter>
        <GoldPage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
}

it("shows the same AC19 estimate on Beranda as the gold detail", () => {
  const portfolio = profile([
    buy("b2", "ANTAM", 20_000, 1_500_000),
    buy("b3", "ANTAM", 30_000, 2_000_000),
  ]);
  state = { status: "ready", profile: portfolio };
  goldPriceState = {
    status: "ready",
    snapshot: { points: [point("ANTAM", 2_204_000)], generatedAt: null },
  };
  const home = showHome();
  expect(screen.getAllByText("Rp11.020.000").length).toBeGreaterThan(0);
  expect(
    screen.getByText("Harga hari ini · 18 Desember 2026"),
  ).toBeInTheDocument();
  expect(screen.getByText("5,0000 g")).toBeInTheDocument();
  home.unmount();

  showGold();
  expect(screen.getAllByText("Rp11.020.000").length).toBeGreaterThan(0);
  expect(
    screen.getByText("Harga hari ini · 18 Desember 2026"),
  ).toBeInTheDocument();
});

it("keeps grams and valid estimates on Beranda when one average cost overflows", () => {
  state = {
    status: "ready",
    profile: profile(
      [],
      [
        {
          id: "a",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "ANTAM",
          weightUnits: 1,
          openingCost: 1_000_000_000_000,
        },
        {
          id: "u",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "UBS",
          weightUnits: 10_000,
          openingCost: 2_000_000,
        },
      ],
    ),
  };
  goldPriceState = {
    status: "ready",
    snapshot: { points: [point("UBS", 2_100_000)], generatedAt: null },
  };
  const home = showHome();
  expect(screen.getAllByText("1,0001 g").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp2.100.000").length).toBeGreaterThan(0);
  expect(screen.getByText(/Estimasi parsial/)).toBeInTheDocument();
  expect(screen.getByText(/1 dari 2 merek/)).toBeInTheDocument();
  expect(
    screen.queryByText("Saldo emas belum dapat ditampilkan"),
  ).not.toBeInTheDocument();
  home.unmount();
});

it("distinguishes missing prices from failed estimates on Beranda", () => {
  state = {
    status: "ready",
    profile: profile(
      [],
      [
        {
          id: "a",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "ANTAM",
          weightUnits: 1,
          openingCost: 1,
        },
        {
          id: "u",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "UBS",
          weightUnits: 1,
          openingCost: 1,
        },
      ],
    ),
  };
  goldPriceState = {
    status: "ready",
    snapshot: {
      points: [point("ANTAM", 2_000), point("UBS", 2_000)],
      generatedAt: null,
    },
  };
  const view = showHome();
  expect(screen.getByText("Estimasi tidak tersedia.")).toBeInTheDocument();
  expect(
    screen.getByText("Estimasi tidak tersedia: ANTAM, UBS."),
  ).toBeInTheDocument();
  expect(screen.queryByText("Belum ada harga.")).not.toBeInTheDocument();
  view.unmount();

  state = {
    status: "ready",
    profile: profile(
      [],
      [
        {
          id: "a",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "ANTAM",
          weightUnits: 10_000,
          openingCost: 2_000_000,
        },
      ],
    ),
  };
  goldPriceState = {
    status: "ready",
    snapshot: { points: [], generatedAt: null },
  };
  showHome();
  expect(screen.getByText("Belum ada harga.")).toBeInTheDocument();
  expect(
    screen.queryByText("Estimasi tidak tersedia."),
  ).not.toBeInTheDocument();
});

it("keeps grams on Beranda when the valuation cannot be computed", () => {
  state = {
    status: "ready",
    profile: profile([buy("b", "ANTAM", 10_000, 0)]),
  };
  showHome();
  expect(screen.getAllByText("1,0000 g").length).toBeGreaterThan(0);
  expect(
    screen.getByText("Valuasi emas belum dapat dihitung."),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("Saldo emas belum dapat ditampilkan"),
  ).not.toBeInTheDocument();
});

it("labels partial coverage on Beranda and masks the estimate in privacy mode", () => {
  state = {
    status: "ready",
    profile: profile(
      [buy("b", "ANTAM", 20_000, 1_500_000)],
      [
        {
          id: "o",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "UBS",
          weightUnits: 10_000,
          openingCost: 2_000_000,
        },
      ],
    ),
  };
  goldPriceState = {
    status: "ready",
    snapshot: { points: [point("ANTAM", 2_200_000)], generatedAt: null },
  };
  const home = showHome();
  expect(
    screen.getByText("Estimasi parsial · 1 dari 2 merek"),
  ).toBeInTheDocument();
  expect(screen.getByText("Belum tercakup: UBS.")).toBeInTheDocument();
  home.unmount();

  localStorage.setItem(hideAmountsKey, "true");
  showHome();
  expect(screen.queryByText("Rp4.400.000")).not.toBeInTheDocument();
  expect(screen.getAllByText("Nominal disembunyikan").length).toBeGreaterThan(
    0,
  );
  expect(screen.getAllByText("Berat disembunyikan").length).toBeGreaterThan(0);
});
