// @vitest-environment node
import { describe, expect, it } from "vitest";
import { reportPeriod } from "../domain/calendar";
import {
  bucketTickLabel,
  chartAxisRupiah,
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

  it("formats percentages and compact chart axes in Indonesian", () => {
    expect(percentText(100)).toBe("100%");
    expect(percentText(97.56)).toBe("97,56%");
    expect(chartAxisRupiah(5_000_000)).toBe("Rp5 jt");
    expect(chartAxisRupiah(2_424_400)).toBe("Rp2,4 jt");
    expect(periodKindLabels).toEqual({
      weekly: "Mingguan",
      monthly: "Bulanan",
      yearly: "Tahunan",
    });
  });
});
