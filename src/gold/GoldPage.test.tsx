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
import PreferencesProvider from "../preferences/PreferencesProvider";
import GoldPage from "./GoldPage";

let state: ProfileState;
let repo: unknown = {};
vi.mock("../accounts/profile-context", () => ({
  useProfile: () => ({ state, repo }),
}));
vi.mock("./gold-price-context", () => ({
  useGoldPrices: () => ({
    state: {
      status: "ready",
      snapshot: { points: [], generatedAt: null },
    },
    refreshStatus: "idle",
    refreshError: null,
    refresh: vi.fn(),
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
  expect(screen.getByText("ANTAM", { selector: "dt" })).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "ANTAM", level: 3 }),
  ).toBeInTheDocument();
  expect(screen.getAllByText("0,0000 g")).toHaveLength(2);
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
