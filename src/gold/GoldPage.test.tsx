import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { Profile } from "../accounts/accounts";
import type { ProfileState } from "../accounts/profile-context";
import PreferencesProvider from "../preferences/PreferencesProvider";
import GoldPage from "./GoldPage";

let state: ProfileState;
vi.mock("../accounts/profile-context", () => ({
  useProfile: () => ({ state }),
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

afterEach(() => localStorage.clear());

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
