import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { GoldPricePoint } from "../domain/gold-prices";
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

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  const { cloneElement } = await import("react");
  return {
    ...actual,
    ResponsiveContainer: ({
      children,
    }: {
      children: React.ReactElement<{ width?: number; height?: number }>;
    }) => cloneElement(children, { width: 640, height: 240 }),
  };
});

function point(publishedDate: string, buybackPerGram: number): GoldPricePoint {
  return {
    brand: "ANTAM",
    source: "Fixture sintetis",
    publishedDate,
    sellPerGram: buybackPerGram + 300_000,
    buybackPerGram,
    fetchedAt: `${publishedDate}T03:00:00.000Z`,
  };
}

function valuation(): GoldValuation {
  return {
    byBrand: new Map([
      ["ANTAM", { brand: "ANTAM", weightUnits: 10_000 } as never],
    ]),
  } as unknown as GoldValuation;
}

it("draws a visible marker for every valid isolated point and skips gaps", () => {
  points = [
    point("2026-11-20", 2_150_000),
    point("2026-12-14", 2_191_000),
    point("2026-12-18", 2_204_000),
  ];
  render(
    <PreferencesProvider>
      <GoldPriceChart valuation={valuation()} today="2026-12-18" />
    </PreferencesProvider>,
  );
  const dots = document.querySelectorAll("circle.gold-chart-dot");
  expect(dots).toHaveLength(6);
  for (const dot of dots) {
    expect(dot).toHaveAttribute("cx");
    expect(dot).toHaveAttribute("cy");
  }
});
