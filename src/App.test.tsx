import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App";
import Nominal from "./Nominal";
import PreferencesProvider from "./preferences/PreferencesProvider";
import { preferencesKey } from "./preferences/preferences";

afterEach(() => localStorage.clear());

function renderRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe("App", () => {
  it("renders Beranda and marks the current page", () => {
    renderRoute("/");

    expect(
      screen.getByRole("heading", { name: "Beranda", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Beranda" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it.each([
    ["/mulai", "Mulai mencatat"],
    ["/riwayat", "Riwayat"],
    ["/riwayat/sintetis", "Detail transaksi"],
    ["/baru", "Tambah catatan"],
    ["/emas", "Tabungan emas"],
    ["/tagihan", "Tagihan"],
    ["/tagihan/sintetis", "Detail tagihan"],
    ["/pengaturan", "Pengaturan"],
    ["/tidak-ada", "Halaman tidak ditemukan"],
  ])("opens %s directly", (path, title) => {
    renderRoute(path);
    expect(
      screen.getByRole("heading", { name: title, level: 1 }),
    ).toBeInTheDocument();
  });
});

describe("Nominal", () => {
  const amount = Number.MAX_SAFE_INTEGER;
  const formatted = "Rp9.007.199.254.740.991";

  function renderAmount() {
    return render(
      <PreferencesProvider>
        <Nominal value={amount} />
      </PreferencesProvider>,
    );
  }

  it("keeps all digits of a long Rupiah value without fractions", () => {
    expect(renderAmount().container).toHaveTextContent(formatted);
  });

  it("removes the raw and formatted amount from markup in privacy mode", () => {
    localStorage.setItem(
      preferencesKey,
      JSON.stringify({ theme: "system", hideAmounts: true }),
    );
    const { container } = renderAmount();
    expect(screen.getByText("Nominal disembunyikan")).toBeInTheDocument();
    expect(container.innerHTML).not.toContain(formatted);
    expect(container.innerHTML).not.toContain(String(amount));
  });
});
