import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { Profile } from "../accounts/accounts";
import { ProfileContext } from "../accounts/profile-context";
import PreferencesProvider from "../preferences/PreferencesProvider";
import { hideAmountsKey } from "../preferences/preferences";
import GoldDetail from "./GoldDetail";
import type { GoldRow } from "./gold-row";

const row = {
  id: "10000000-0000-4000-8000-000000000000",
  kind: "gold_buy",
  title: "Beli emas ANTAM",
  amount: 2_000_000,
  fee: 0,
  accountId: "20000000-0000-4000-8000-000000000000",
  destinationId: null,
  categoryId: null,
  liabilityId: null,
  date: "2026-12-15",
  notes: null,
  gold: { brand: "ANTAM", weightUnits: 10000, pricePerGram: 2_000_000 },
  createdAt: "2026-12-15T03:00:00.000Z",
  updatedAt: "2026-12-15T03:00:00.000Z",
  revision: 1,
} satisfies GoldRow;

function profile(archived: boolean) {
  return {
    settings: { startDate: "2026-12-01" },
    accounts: [
      {
        id: row.accountId,
        name: "Tunai",
        openingDate: "2026-12-01",
        openingBalance: 2_000_000,
        archivedAt: archived ? "2026-12-16T03:00:00.000Z" : null,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        revision: archived ? 2 : 1,
      },
    ],
    transactions: [row],
    goldOpenings: [],
    categories: [],
    liabilities: [],
    installments: [],
    payments: [],
    balances: { byAccount: new Map(), total: 0 },
  } as unknown as Profile;
}

function show(archived: boolean) {
  const data = profile(archived);
  const repo = {
    commitWith: vi.fn(),
    list: vi.fn(async () => []),
  };
  return render(
    <ProfileContext.Provider
      value={{
        repo: repo as never,
        state: { status: "ready", profile: data },
        retry: vi.fn(),
      }}
    >
      <PreferencesProvider>
        <MemoryRouter>
          <GoldDetail profile={data} row={row} base="/emas" />
        </MemoryRouter>
      </PreferencesProvider>
    </ProfileContext.Provider>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("offers correction and deletion actions for an active account", () => {
  show(false);
  expect(
    screen.getByRole("link", { name: "Ubah transaksi emas" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Hapus transaksi emas" }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/sudah diarsipkan/)).not.toBeInTheDocument();
});

it("hides invalid actions for an archived account while keeping details readable", () => {
  show(true);
  expect(
    screen.queryByRole("link", { name: "Ubah transaksi emas" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Hapus transaksi emas" }),
  ).not.toBeInTheDocument();
  expect(screen.getByText(/sudah diarsipkan/)).toHaveTextContent(
    "Transaksi tetap dapat dilihat di riwayat",
  );
  expect(screen.getByText("Beli emas ANTAM")).toBeInTheDocument();
  expect(screen.getByText("1,0000 g")).toBeInTheDocument();
  expect(screen.getByText("Tunai (arsip)")).toBeInTheDocument();
});

it("masks amounts and weights on an archived account in privacy mode", () => {
  localStorage.setItem(hideAmountsKey, "true");
  const view = show(true);
  expect(screen.queryByText(/2\.000\.000/)).not.toBeInTheDocument();
  expect(view.container.innerHTML).not.toContain("1,0000");
  expect(screen.getAllByText("Nominal disembunyikan").length).toBeGreaterThan(
    0,
  );
  expect(screen.getByText("Berat disembunyikan")).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Ubah transaksi emas" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(/Tampilkan nominal sebelum mengubah/),
  ).toBeInTheDocument();
});
