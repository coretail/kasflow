import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { Profile } from "../accounts/accounts";
import PreferencesProvider from "../preferences/PreferencesProvider";
import { hideAmountsKey } from "../preferences/preferences";
import type { GoldCorrectionImpact } from "./corrections";
import GoldImpact from "./GoldImpact";

const profile = {
  accounts: [
    { id: "cash", name: "Tunai" },
    { id: "bank", name: "Bank" },
  ],
} as unknown as Profile;

const impact = {
  before: null,
  after: null,
  brands: [
    { brand: "ANTAM", before: 10000, after: 0 },
    { brand: "UBS", before: 0, after: 22000 },
  ],
  cash: [
    { accountId: "cash", before: 0, after: -2_400_000 },
    { accountId: "bank", before: 1_000_000, after: 500_000 },
  ],
  totalWeight: { before: 10000, after: 22000 },
} as unknown as GoldCorrectionImpact;

function show(value: GoldCorrectionImpact) {
  return render(
    <PreferencesProvider>
      <GoldImpact impact={value} profile={profile} />
    </PreferencesProvider>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("warns once per negative account with its name and before/after balances", () => {
  show(impact);
  const warnings = screen.getAllByRole("alert");
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toHaveTextContent("Peringatan saldo kas negatif");
  expect(warnings[0]).toHaveTextContent("Tunai");
  expect(warnings[0]).toHaveTextContent("sebelum Rp0");
  expect(warnings[0]).toHaveTextContent("setelah -Rp2.400.000");
  expect(warnings[0]).toHaveTextContent("tetap dapat menyimpan");
  expect(warnings[0]).not.toHaveTextContent("Bank");
  expect(screen.getByText("Saldo ANTAM")).toBeInTheDocument();
  expect(screen.getAllByText("0,0000 g")).toHaveLength(2);
  expect(screen.getAllByText("2,2000 g")).toHaveLength(2);
});

it("does not warn when every impacted cash balance remains non-negative", () => {
  show({
    ...impact,
    cash: [
      { accountId: "cash", before: 1_000_000, after: 0 },
      { accountId: "bank", before: 1_000_000, after: 500_000 },
    ],
  } as unknown as GoldCorrectionImpact);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("masks warning balances when privacy mode hides amounts", () => {
  localStorage.setItem(hideAmountsKey, "true");
  show(impact);
  const warning = screen.getByRole("alert");
  expect(warning).toHaveTextContent("Tunai");
  expect(warning).toHaveTextContent("Peringatan saldo kas negatif");
  expect(warning).toHaveTextContent("Nominal disembunyikan");
  expect(warning).not.toHaveTextContent("2.400.000");
  expect(warning).not.toHaveTextContent("Rp0");
});
