// @vitest-environment node
import { expect, it } from "vitest";
import type { GoldPricePoint } from "../domain/gold-prices";
import { goldChartData } from "./gold-chart-data";

function point(
  brand: "ANTAM" | "UBS" | "Galeri 24",
  publishedDate: string,
  buybackPerGram = 2_200_000,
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

it("builds 30 Jakarta calendar days with gaps for missing publications", () => {
  const series = goldChartData(
    [
      point("ANTAM", "2026-12-14", 2_204_000),
      point("ANTAM", "2026-12-18", 2_204_000),
      point("UBS", "2026-12-18", 2_100_000),
    ],
    "ANTAM",
    "2026-12-18",
  );
  expect(series.start).toBe("2026-11-19");
  expect(series.end).toBe("2026-12-18");
  expect(series.data).toHaveLength(30);
  expect(series.pointCount).toBe(2);
  expect(series.data[0]).toEqual({
    date: "2026-11-19",
    sellPerGram: null,
    buybackPerGram: null,
  });
  expect(series.data.find((row) => row.date === "2026-12-14")).toMatchObject({
    buybackPerGram: 2_204_000,
    sellPerGram: 2_504_000,
  });
  expect(series.data.find((row) => row.date === "2026-12-15")).toMatchObject({
    buybackPerGram: null,
    sellPerGram: null,
  });
  expect(series.data.at(-1)).toMatchObject({
    date: "2026-12-18",
    buybackPerGram: 2_204_000,
  });
});

it("keeps isolated 20 November, 14 December and 18 December points as gaps", () => {
  const series = goldChartData(
    [
      point("ANTAM", "2026-11-20", 2_204_000),
      point("ANTAM", "2026-12-14", 2_191_000),
      point("ANTAM", "2026-12-18", 2_204_000),
    ],
    "ANTAM",
    "2026-12-18",
  );
  expect(series.start).toBe("2026-11-19");
  expect(series.pointCount).toBe(3);
  expect(
    series.data
      .filter((row) => row.buybackPerGram !== null)
      .map((row) => row.date),
  ).toEqual(["2026-11-20", "2026-12-14", "2026-12-18"]);
  expect(series.data.find((row) => row.date === "2026-11-21")).toMatchObject({
    buybackPerGram: null,
    sellPerGram: null,
  });
});

it("crosses month and year boundaries using the Jakarta calendar", () => {
  const series = goldChartData(
    [point("ANTAM", "2026-01-01", 2_000_000)],
    "ANTAM",
    "2026-01-10",
  );
  expect(series.start).toBe("2025-12-12");
  expect(series.data[0]?.date).toBe("2025-12-12");
  expect(series.data.find((row) => row.date === "2026-01-01")).toMatchObject({
    buybackPerGram: 2_000_000,
  });
  expect(series.pointCount).toBe(1);
});

it("keeps a single point and an empty series distinct", () => {
  const single = goldChartData(
    [point("UBS", "2026-12-18")],
    "UBS",
    "2026-12-18",
  );
  expect(single.pointCount).toBe(1);
  expect(single.data.filter((row) => row.buybackPerGram !== null)).toHaveLength(
    1,
  );

  const empty = goldChartData([], "UBS", "2026-12-18");
  expect(empty.pointCount).toBe(0);
  expect(empty.data).toHaveLength(30);
  expect(
    empty.data.every(
      (row) => row.buybackPerGram === null && row.sellPerGram === null,
    ),
  ).toBe(true);
});

it("ignores other brands and points outside the 30-day window", () => {
  const series = goldChartData(
    [
      point("ANTAM", "2026-11-18"),
      point("ANTAM", "2026-12-18"),
      point("Galeri 24", "2026-12-18"),
    ],
    "ANTAM",
    "2026-12-18",
  );
  expect(series.pointCount).toBe(1);
  expect(series.data[0]?.date).toBe("2026-11-19");
});
