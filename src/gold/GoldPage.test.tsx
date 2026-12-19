import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Profile } from "../accounts/accounts";
import type { ProfileState } from "../accounts/profile-context";
import type { GoldPricePoint } from "../domain/gold-prices";
import { hideAmountsKey } from "../preferences/preferences";
import PreferencesProvider from "../preferences/PreferencesProvider";
import GoldPage from "./GoldPage";

let state: ProfileState;
let repo: unknown = {};
let goldPriceState:
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | {
      status: "ready";
      snapshot: { points: GoldPricePoint[]; generatedAt: string | null };
    } = {
  status: "ready",
  snapshot: { points: [], generatedAt: null },
};
let goldRefreshStatus = "idle";
const refresh = vi.fn(async () => ({ status: "updated" }));
vi.mock("../accounts/profile-context", () => ({
  useProfile: () => ({ state, repo }),
}));
vi.mock("../useJakartaToday", () => ({
  useJakartaToday: () => "2026-12-18",
}));
vi.mock("./gold-price-context", () => ({
  useGoldPrices: () => ({
    state: goldPriceState,
    refreshStatus: goldRefreshStatus,
    refreshError: null,
    refresh,
  }),
}));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  goldPriceState = {
    status: "ready",
    snapshot: { points: [], generatedAt: null },
  };
  goldRefreshStatus = "idle";
  refresh.mockClear();
  vi.restoreAllMocks();
});

function show() {
  return render(
    <PreferencesProvider>
      <MemoryRouter>
        <GoldPage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
}

it("shows loading, storage failure, and an uninitialized profile", () => {
  state = { status: "loading" };
  const view = show();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Memuat kepemilikan emas",
  );
  state = { status: "error", error: { code: "storage" } as never };
  view.rerender(
    <PreferencesProvider>
      <MemoryRouter>
        <GoldPage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
  expect(screen.getByText(/belum dapat dimuat/)).toBeInTheDocument();
  state = { status: "ready", profile: { settings: undefined } as Profile };
  view.rerender(
    <PreferencesProvider>
      <MemoryRouter>
        <GoldPage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
  expect(screen.getByRole("link", { name: "Mulai mencatat" })).toHaveAttribute(
    "href",
    "/mulai",
  );
});

it("reports invalid holdings without inventing a zero balance", () => {
  state = {
    status: "ready",
    profile: {
      settings: { startDate: "2026-12-01" },
      goldOpenings: [{ brand: "ANTAM", weightUnits: 0 }],
      transactions: [],
    } as unknown as Profile,
  };
  show();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Saldo emas belum dapat dihitung",
  );
  expect(screen.queryByText("0,0000 g")).not.toBeInTheDocument();
});

it("keeps a sold-out brand visible with its zero balance", () => {
  state = {
    status: "ready",
    profile: {
      settings: { startDate: "2026-12-01" },
      accounts: [],
      goldOpenings: [
        { id: "a", brand: "ANTAM", weightUnits: 10000, openingCost: null },
      ],
      transactions: [
        {
          id: "a",
          kind: "gold_sell",
          title: "Jual emas ANTAM",
          amount: 2000000,
          accountId: "account",
          date: "2026-12-16",
          createdAt: "2026-12-16T03:00:00.000Z",
          gold: { brand: "ANTAM", weightUnits: 10000, pricePerGram: 2000000 },
        },
      ],
    } as unknown as Profile,
  };
  show();
  expect(screen.getByText("Sudah punya emas?")).toBeInTheDocument();
  expect(
    screen.getAllByRole("heading", { name: "ANTAM", level: 3 }).length,
  ).toBeGreaterThan(0);
  expect(screen.getAllByText("0,0000 g")).toHaveLength(3);
  expect(screen.getAllByText("Tidak ada saldo").length).toBeGreaterThan(0);
});

it("coordinates manual and opening editors so only one draft blocker is active", async () => {
  state = {
    status: "ready",
    profile: {
      settings: { id: "settings", startDate: "2026-12-01" },
      accounts: [],
      categories: [],
      transactions: [],
      liabilities: [],
      installments: [],
      payments: [],
      goldOpenings: [
        {
          id: "opening",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "ANTAM",
          weightUnits: 10000,
          openingCost: null,
        },
      ],
      goldManualPrices: [],
    } as unknown as Profile,
  };
  repo = { list: vi.fn(async () => []), get: vi.fn(async () => undefined) };
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  const router = createMemoryRouter(
    [
      {
        path: "/emas",
        element: <GoldPage />,
        children: [
          { path: "baru", element: <p>Form emas tujuan</p> },
          { path: ":id", element: <p>Detail emas tujuan</p> },
        ],
      },
      { path: "/", element: <p>Beranda tujuan</p> },
      { path: "/riwayat", element: <p>Riwayat tujuan</p> },
    ],
    { initialEntries: ["/emas"] },
  );
  render(
    <PreferencesProvider>
      <RouterProvider router={router} />
    </PreferencesProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Catat saldo awal" }));
  expect(
    screen.getByRole("heading", { name: "Catat saldo awal" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Isi harga manual" }),
  ).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Batal" }));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Isi harga manual" }),
    ).toBeEnabled(),
  );

  fireEvent.click(screen.getByRole("button", { name: "Isi harga manual" }));
  expect(
    screen.getByRole("heading", { name: "Isi harga manual" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Catat saldo awal" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: /Hapus saldo awal ANTAM/ }),
  ).toBeDisabled();

  fireEvent.change(screen.getByLabelText("Buyback (Rp/gram)"), {
    target: { value: "2150000" },
  });
  fireEvent.click(screen.getByRole("link", { name: "Beli emas" }));
  const dialog = screen.getByRole("dialog", { name: "Buang perubahan?" });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Buang perubahan" }),
  );
  await waitFor(() =>
    expect(screen.getByText("Form emas tujuan")).toBeInTheDocument(),
  );

  await act(async () => {
    await router.navigate("/emas");
  });
  await waitFor(() =>
    expect(
      screen.getByRole("heading", { name: "Harga acuan manual" }),
    ).toBeInTheDocument(),
  );
  expect(screen.queryByText("Form emas tujuan")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Isi harga manual" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Catat saldo awal" }),
  ).toBeEnabled();

  const messages = [...errorSpy.mock.calls, ...warnSpy.mock.calls]
    .flat()
    .map(String)
    .join(" ");
  expect(messages).not.toMatch(/multiple|blocker/i);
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

function goldBuy(
  id: string,
  brand: string,
  weightUnits: number,
  pricePerGram: number,
  date = "2026-12-01",
) {
  return {
    id,
    createdAt: `${date}T03:00:00.000Z`,
    updatedAt: `${date}T03:00:00.000Z`,
    revision: 1,
    kind: "gold_buy" as const,
    accountId: "account",
    amount: (weightUnits * pricePerGram) / 10_000,
    date,
    title: `Beli emas ${brand}`,
    notes: null,
    fee: 0,
    categoryId: null,
    destinationId: null,
    liabilityId: null,
    gold: { brand, weightUnits, pricePerGram },
  };
}

function goldSell(
  id: string,
  brand: string,
  weightUnits: number,
  pricePerGram: number,
  date = "2026-12-10",
) {
  return {
    ...goldBuy(id, brand, weightUnits, pricePerGram, date),
    kind: "gold_sell" as const,
    title: `Jual emas ${brand}`,
  };
}

function profileWith(
  transactions: unknown[],
  goldOpenings: unknown[] = [],
  goldManualPrices: unknown[] = [],
) {
  return {
    settings,
    accounts: [],
    categories: [],
    transactions,
    liabilities: [],
    installments: [],
    payments: [],
    goldOpenings,
    goldManualPrices,
    balances: { total: 0, byAccount: new Map() },
  } as unknown as Profile;
}

function pricePoint(
  brand: "ANTAM" | "UBS" | "Galeri 24",
  buybackPerGram: number,
  publishedDate = "2026-12-18",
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

function readyPrices(points: GoldPricePoint[]) {
  return {
    status: "ready" as const,
    snapshot: { points, generatedAt: "2026-12-18T03:00:00.000Z" },
  };
}

it("shows the AC19 valuation and price panel, then the AC20 loss after a sale", () => {
  const buys = [
    goldBuy("b2", "ANTAM", 20_000, 1_500_000),
    goldBuy("b3", "ANTAM", 30_000, 2_000_000),
  ];
  state = { status: "ready", profile: profileWith(buys) };
  goldPriceState = readyPrices([pricePoint("ANTAM", 2_204_000)]);
  const view = show();

  expect(screen.getAllByText("Estimasi buyback").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp11.020.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp9.000.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp1.800.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("+Rp2.020.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("(22,44%)").length).toBeGreaterThan(0);
  expect(
    screen.getByText("Harga hari ini · 18 Desember 2026"),
  ).toBeInTheDocument();
  expect(screen.getByText("Rp2.504.000")).toBeInTheDocument();
  expect(screen.getAllByText("Rp2.204.000").length).toBeGreaterThan(0);

  state = {
    status: "ready",
    profile: profileWith([...buys, goldSell("s1", "ANTAM", 10_000, 2_100_000)]),
  };
  goldPriceState = readyPrices([pricePoint("ANTAM", 1_700_000)]);
  view.rerender(
    <PreferencesProvider>
      <MemoryRouter>
        <GoldPage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
  expect(screen.getAllByText("-Rp400.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("+Rp300.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp7.200.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp6.800.000").length).toBeGreaterThan(0);
});

it("keeps grams, history and manual prices when one brand estimate is unavailable", () => {
  state = {
    status: "ready",
    profile: profileWith(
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
          weightUnits: 10_000,
          openingCost: 2_000_000,
        },
      ],
    ),
  };
  goldPriceState = readyPrices([
    pricePoint("ANTAM", 2_000, "2026-12-17"),
    pricePoint("UBS", 2_100_000, "2026-12-17"),
  ]);
  show();
  expect(
    screen.getByText("Estimasi parsial · 1 dari 2 merek"),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Estimasi tidak tersedia: ANTAM/),
  ).toBeInTheDocument();
  expect(screen.getAllByText("Tidak tersedia").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp2.100.000").length).toBeGreaterThan(0);
  expect(screen.getByRole("link", { name: "Beli emas" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Jual emas" })).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Isi harga manual" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Riwayat emas")).toBeInTheDocument();
  expect(
    screen.queryByText("Saldo emas belum dapat dihitung"),
  ).not.toBeInTheDocument();
});

it("keeps valid brands when one average cost overflows", () => {
  state = {
    status: "ready",
    profile: profileWith(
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
  goldPriceState = readyPrices([pricePoint("UBS", 2_100_000)]);
  show();
  expect(screen.getAllByText("1,0001 g").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp2.100.000").length).toBeGreaterThan(0);
  expect(screen.getByText("+Rp100.000")).toBeInTheDocument();
  expect(screen.getByText("(5,00%)")).toBeInTheDocument();
  expect(screen.getAllByText("Tidak tersedia").length).toBeGreaterThan(0);
  expect(screen.getByText("Belum tercakup: ANTAM.")).toBeInTheDocument();
  expect(
    screen.queryByText("Saldo emas belum dapat dihitung"),
  ).not.toBeInTheDocument();
});

it("distinguishes missing prices from failed estimates and total overflow", () => {
  state = {
    status: "ready",
    profile: profileWith(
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
  goldPriceState = readyPrices([
    pricePoint("ANTAM", 2_000),
    pricePoint("UBS", 2_000),
  ]);
  const view = show();
  expect(screen.getAllByText("0,0002 g").length).toBeGreaterThan(0);
  expect(
    screen.getByText("Estimasi tidak tersedia: ANTAM, UBS."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Belum ada harga/)).not.toBeInTheDocument();
  expect(screen.getAllByText("Tidak tersedia").length).toBeGreaterThan(0);
  view.unmount();

  state = {
    status: "ready",
    profile: profileWith(
      [],
      [
        {
          id: "a",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "ANTAM",
          weightUnits: 10_000,
          openingCost: 1,
        },
        {
          id: "u",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "UBS",
          weightUnits: 10_000,
          openingCost: 1,
        },
      ],
    ),
  };
  goldPriceState = readyPrices([
    pricePoint("ANTAM", 8_000_000_000_000_000),
    pricePoint("UBS", 8_000_000_000_000_000),
  ]);
  show();
  expect(
    screen.getByText(
      "Total estimasi tidak tersedia karena melebihi batas perhitungan.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Belum ada harga/)).not.toBeInTheDocument();
  expect(screen.getAllByText("Tidak tersedia").length).toBeGreaterThan(0);
});

it("keeps grams and valid brands when the total cost basis overflows", () => {
  state = {
    status: "ready",
    profile: profileWith(
      [],
      [
        {
          id: "a",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "ANTAM",
          weightUnits: 10_000,
          openingCost: 5_000_000_000_000_000,
        },
        {
          id: "u",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "UBS",
          weightUnits: 10_000,
          openingCost: 5_000_000_000_000_000,
        },
      ],
    ),
  };
  goldPriceState = readyPrices([
    pricePoint("ANTAM", 2_100_000),
    pricePoint("UBS", 2_100_000),
  ]);
  const view = show();
  expect(screen.getAllByText("2,0000 g").length).toBeGreaterThan(0);
  expect(
    screen.getAllByText("Rp5.000.000.000.000.000").length,
  ).toBeGreaterThanOrEqual(2);
  expect(screen.getAllByText("Rp2.100.000").length).toBeGreaterThanOrEqual(2);
  expect(screen.getAllByText("Tidak tersedia").length).toBeGreaterThan(0);
  expect(
    screen.queryByRole("link", { name: "Lengkapi modal awal" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByText("Saldo emas belum dapat dihitung"),
  ).not.toBeInTheDocument();
  view.unmount();

  state = {
    status: "ready",
    profile: profileWith(
      [
        {
          id: "b1",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          kind: "gold_buy",
          accountId: "account",
          amount: 5_000_000_000_000_000,
          date: "2026-12-01",
          title: "Beli emas ANTAM",
          notes: null,
          fee: 0,
          categoryId: null,
          destinationId: null,
          liabilityId: null,
          gold: {
            brand: "ANTAM",
            weightUnits: 10_000,
            pricePerGram: 5_000_000_000_000_000,
          },
        },
        {
          id: "b2",
          createdAt: "2026-12-02T03:00:00.000Z",
          updatedAt: "2026-12-02T03:00:00.000Z",
          revision: 1,
          kind: "gold_buy",
          accountId: "account",
          amount: 5_000_000_000_000_000,
          date: "2026-12-02",
          title: "Beli emas ANTAM",
          notes: null,
          fee: 0,
          categoryId: null,
          destinationId: null,
          liabilityId: null,
          gold: {
            brand: "ANTAM",
            weightUnits: 10_000,
            pricePerGram: 5_000_000_000_000_000,
          },
        },
      ],
      [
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
  show();
  expect(screen.getAllByText("3,0000 g").length).toBeGreaterThan(0);
  const brands = screen.getByRole("region", { name: "Valuasi per merek" });
  const antam = within(brands)
    .getByRole("heading", { name: "ANTAM" })
    .closest(".account-preview") as HTMLElement;
  expect(within(antam).getAllByText("Tidak tersedia").length).toBeGreaterThan(
    0,
  );
  const ubs = within(brands)
    .getByRole("heading", { name: "UBS" })
    .closest(".account-preview") as HTMLElement;
  expect(within(ubs).getAllByText("Rp2.000.000").length).toBeGreaterThan(0);
});

it("shows realized gain overflow as unavailable without hiding valid holdings", () => {
  state = {
    status: "ready",
    profile: profileWith(
      [
        goldSell("sa", "ANTAM", 10_000, 2_100_000, "2026-12-10"),
        goldSell("su", "UBS", 10_000, 2_100_000, "2026-12-11"),
      ],
      [
        {
          id: "a",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "ANTAM",
          weightUnits: 10_000,
          openingCost: 5_000_000_000_000_000,
        },
        {
          id: "u",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "UBS",
          weightUnits: 10_000,
          openingCost: 5_000_000_000_000_000,
        },
        {
          id: "g",
          createdAt: "2026-12-01T03:00:00.000Z",
          updatedAt: "2026-12-01T03:00:00.000Z",
          revision: 1,
          brand: "Galeri 24",
          weightUnits: 10_000,
          openingCost: 2_000_000,
        },
      ],
    ),
  };
  goldPriceState = readyPrices([pricePoint("Galeri 24", 2_100_000)]);
  const view = show();
  const summary = screen.getByRole("region", { name: "Ringkasan valuasi" });
  const brands = screen.getByRole("region", { name: "Valuasi per merek" });
  expect(screen.getAllByText("1,0000 g").length).toBeGreaterThan(0);
  expect(summary).toHaveTextContent("Rp2.100.000");
  expect(summary).toHaveTextContent("+Rp100.000");
  expect(within(summary).getByText("Tidak tersedia")).toBeInTheDocument();
  expect(
    within(brands).getAllByText("-Rp4.999.999.997.900.000").length,
  ).toBeGreaterThanOrEqual(2);
  expect(
    screen.queryByText("Saldo emas belum dapat dihitung"),
  ).not.toBeInTheDocument();
  view.unmount();

  localStorage.setItem(hideAmountsKey, "true");
  show();
  expect(
    screen.getAllByText("Hasil investasi disembunyikan").length,
  ).toBeGreaterThan(0);
  expect(screen.queryByText("Tidak tersedia")).not.toBeInTheDocument();
});

it("shows a per-brand realized gain overflow as unavailable", () => {
  const cycles = [1, 2, 3].flatMap((cycle) => [
    goldBuy(
      `b${cycle}`,
      "ANTAM",
      10_000,
      5_000_000_000_000_000,
      `2026-12-0${cycle * 2 - 1}`,
    ),
    goldSell(`s${cycle}`, "ANTAM", 10_000, 1, `2026-12-0${cycle * 2}`),
  ]);
  state = { status: "ready", profile: profileWith(cycles) };
  show();
  const brands = screen.getByRole("region", { name: "Valuasi per merek" });
  const antam = within(brands)
    .getByRole("heading", { name: "ANTAM" })
    .closest(".account-preview") as HTMLElement;
  expect(within(antam).getByText("Tidak tersedia")).toBeInTheDocument();
});

it("keeps holdings and actions when the valuation itself cannot be computed", () => {
  state = {
    status: "ready",
    profile: profileWith([goldBuy("b", "ANTAM", 10_000, 0)]),
  };
  show();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Valuasi emas belum dapat dihitung",
  );
  expect(screen.getAllByText("1,0000 g").length).toBeGreaterThan(0);
  expect(screen.getByRole("link", { name: "Beli emas" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Jual emas" })).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Isi harga manual" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Riwayat emas")).toBeInTheDocument();
  expect(
    screen.queryByText("Saldo emas belum dapat dihitung"),
  ).not.toBeInTheDocument();
});

it("labels partial coverage, missing brands, and lets automatic replace manual on the same date", () => {
  state = {
    status: "ready",
    profile: profileWith(
      [goldBuy("b", "ANTAM", 20_000, 1_500_000)],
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
  goldPriceState = readyPrices([pricePoint("ANTAM", 2_200_000)]);
  const view = show();
  expect(
    screen.getByText("Estimasi parsial · 1 dari 2 merek"),
  ).toBeInTheDocument();
  expect(screen.getByText("Belum tercakup: UBS.")).toBeInTheDocument();
  expect(screen.getAllByText("Rp4.400.000").length).toBeGreaterThan(0);

  state = {
    status: "ready",
    profile: profileWith(
      [goldBuy("b", "ANTAM", 20_000, 1_500_000)],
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
      [
        {
          id: "m",
          createdAt: "2026-12-18T03:00:00.000Z",
          updatedAt: "2026-12-18T03:00:00.000Z",
          revision: 1,
          brand: "UBS",
          publishedDate: "2026-12-18",
          buybackPerGram: 2_100_000,
        },
      ],
    ),
  };
  view.rerender(
    <PreferencesProvider>
      <MemoryRouter>
        <GoldPage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
  expect(screen.queryByText(/Estimasi parsial/)).not.toBeInTheDocument();
  expect(screen.getAllByText("Rp6.500.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp5.000.000").length).toBeGreaterThan(0);

  goldPriceState = readyPrices([
    pricePoint("ANTAM", 2_200_000),
    pricePoint("UBS", 2_150_000),
  ]);
  view.rerender(
    <PreferencesProvider>
      <MemoryRouter>
        <GoldPage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
  expect(screen.getAllByText("Rp6.550.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp5.000.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Otomatis").length).toBeGreaterThan(0);
});

it("masks weights, amounts and percentages in privacy mode", () => {
  localStorage.setItem(hideAmountsKey, "true");
  state = {
    status: "ready",
    profile: profileWith([goldBuy("b", "ANTAM", 20_000, 1_500_000)]),
  };
  goldPriceState = readyPrices([pricePoint("ANTAM", 2_200_000)]);
  show();
  expect(screen.getAllByText("Nominal disembunyikan").length).toBeGreaterThan(
    0,
  );
  expect(screen.getAllByText("Berat disembunyikan").length).toBeGreaterThan(0);
  expect(
    screen.getAllByText("Hasil investasi disembunyikan").length,
  ).toBeGreaterThan(0);
  expect(screen.queryByText("Rp4.400.000")).not.toBeInTheDocument();
  expect(screen.queryByText("22,44%")).not.toBeInTheDocument();
  expect(screen.queryByText(/^Laba /)).not.toBeInTheDocument();
  expect(screen.queryByText(/^Rugi /)).not.toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Kepemilikan emas" }).textContent,
  ).not.toMatch(/[+−-]Rp/);
});

it("reports offline and failed price refresh states and keeps the manual action", () => {
  state = {
    status: "ready",
    profile: profileWith([goldBuy("b", "ANTAM", 10_000, 2_000_000)]),
  };
  goldRefreshStatus = "offline";
  const view = show();
  expect(
    screen.getByText("Offline. Menampilkan harga tersimpan."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Perbarui" }));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole("link", { name: "Atur harga manual" }),
  ).toHaveAttribute("href", "#gold-manual-prices");

  goldRefreshStatus = "failed";
  view.rerender(
    <PreferencesProvider>
      <MemoryRouter>
        <GoldPage />
      </MemoryRouter>
    </PreferencesProvider>,
  );
  expect(screen.getByText(/Belum bisa memperbarui harga/)).toBeInTheDocument();
});

it("applies privacy mode from another tab without losing the valuation", () => {
  state = {
    status: "ready",
    profile: profileWith([goldBuy("b", "ANTAM", 20_000, 1_500_000)]),
  };
  goldPriceState = readyPrices([pricePoint("ANTAM", 2_200_000)]);
  show();
  expect(screen.getAllByText("Rp4.400.000").length).toBeGreaterThan(0);

  localStorage.setItem(hideAmountsKey, "true");
  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: hideAmountsKey, newValue: "true" }),
    );
  });
  expect(screen.queryByText("Rp4.400.000")).not.toBeInTheDocument();
  expect(screen.getAllByText("Nominal disembunyikan").length).toBeGreaterThan(
    0,
  );
});
