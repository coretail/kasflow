// @vitest-environment node
import { describe, expect, it } from "vitest";
import { reportPeriod } from "../domain/calendar";
import {
  bucketFullLabel,
  bucketTickLabel,
  chartAxisFormatter,
  chartAxisRupiah,
  chartAxisUnit,
  percentText,
  periodKindLabels,
  periodLabel,
} from "./dashboard";

describe("dashboard period formatting", () => {
  it("labels weekly, monthly, and yearly periods for the Jakarta calendar", () => {
    expect(periodLabel(reportPeriod("monthly", "2026-12-15"))).toBe(
      "Desember 2026",
    );
    expect(periodLabel(reportPeriod("yearly", "2026-12-15"))).toBe("2026");
    expect(periodLabel(reportPeriod("weekly", "2027-01-01"))).toBe(
      "28 Des 2026 – 3 Jan 2027",
    );
    expect(periodLabel(reportPeriod("weekly", "2026-12-16"))).toBe(
      "14–20 Des 2026",
    );
  });

  it("uses daily labels for weekly and monthly points but monthly ticks for a year", () => {
    const monthly = reportPeriod("monthly", "2026-12-15");
    expect(bucketTickLabel(monthly, "2026-12-05")).toBe("5 Des");
    expect(
      bucketTickLabel(reportPeriod("yearly", "2026-12-15"), "2026-02-01"),
    ).toBe("Feb");
  });

  it("labels yearly aggregates with month and year while keeping full dates for shorter periods", () => {
    const yearly = reportPeriod("yearly", "2026-12-15");
    expect(bucketFullLabel(yearly, "2026-01-01")).toBe("Januari 2026");
    expect(bucketFullLabel(yearly, "2026-12-01")).toBe("Desember 2026");

    const monthly = reportPeriod("monthly", "2026-12-15");
    expect(bucketFullLabel(monthly, "2026-12-05")).toBe("5 Desember 2026");

    const weekly = reportPeriod("weekly", "2026-12-16");
    expect(bucketFullLabel(weekly, "2026-12-14")).toBe("14 Desember 2026");
  });

  it("formats percentages and compact chart axes in Indonesian", () => {
    expect(percentText(100)).toBe("100%");
    expect(percentText(97.56)).toBe("97,56%");
    expect(chartAxisRupiah(5_000_000)).toBe("Rp5 jt");
    expect(chartAxisRupiah(2_424_400)).toBe("Rp2,42 jt");
    expect(periodKindLabels).toEqual({
      weekly: "Mingguan",
      monthly: "Bulanan",
      yearly: "Tahunan",
    });
  });

  it("scales axis units adaptively from rupiah through miliar", () => {
    expect(chartAxisUnit(0)).toBe("rupiah");
    expect(chartAxisUnit(999)).toBe("rupiah");
    expect(chartAxisUnit(10_000)).toBe("ribu");
    expect(chartAxisUnit(999_999)).toBe("ribu");
    expect(chartAxisUnit(1_000_000)).toBe("juta");
    expect(chartAxisUnit(999_999_999)).toBe("juta");
    expect(chartAxisUnit(1_000_000_000)).toBe("miliar");

    const small = chartAxisFormatter(40_000);
    expect(small(0)).toBe("Rp0");
    expect(small(10_000)).toBe("Rp10 rb");
    expect(small(20_000)).toBe("Rp20 rb");
    expect(small(40_000)).toBe("Rp40 rb");
    expect(small(10_000)).not.toContain("jt");

    const rupiah = chartAxisFormatter(500);
    expect(rupiah(100)).toBe("Rp100");
    expect(rupiah(500)).toBe("Rp500");

    const millions = chartAxisFormatter(2_424_400);
    expect(millions(1_000_000)).toBe("Rp1 jt");
    expect(millions(2_424_400)).toBe("Rp2,42 jt");

    const billions = chartAxisFormatter(1_250_000_000);
    expect(billions(250_000_000)).toBe("Rp0,25 M");
    expect(billions(1_250_000_000)).toBe("Rp1,25 M");
  });

  it("keeps axis tick labels distinct instead of collapsing through rounding", () => {
    const smallTicks = [0, 10_000, 20_000, 30_000, 40_000].map(
      chartAxisFormatter(40_000),
    );
    expect(new Set(smallTicks).size).toBe(smallTicks.length);

    const millionTicks = [0, 250_000, 500_000, 750_000, 1_000_000].map(
      chartAxisFormatter(1_000_000),
    );
    expect(new Set(millionTicks).size).toBe(millionTicks.length);

    const billionTicks = [
      0, 250_000_000, 500_000_000, 750_000_000, 1_000_000_000,
    ].map(chartAxisFormatter(1_000_000_000));
    expect(new Set(billionTicks).size).toBe(billionTicks.length);
  });
});
