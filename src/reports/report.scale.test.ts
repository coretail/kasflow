// @vitest-environment node
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { reportPeriod } from "../domain/calendar";
import { reportScaleProfile, reportScaleToday } from "./fixtures/report-scale";
import { nextBillSummary } from "./next-bill";
import { reportSummary } from "./report";

describe("report selectors at scale", () => {
  it("aggregates 10,000 transactions and 1,000 liabilities within one second", () => {
    const profile = reportScaleProfile();
    expect(profile.transactions).toHaveLength(10_000);
    expect(profile.liabilities).toHaveLength(1_000);

    const started = performance.now();
    const result = reportSummary(
      profile,
      reportPeriod("monthly", reportScaleToday),
      reportScaleToday,
    );
    const elapsed = performance.now() - started;

    expect(result.today).toEqual({
      date: reportScaleToday,
      actualBalance: 9_000_000,
      activeObligations: 0,
      balanceAfterObligations: 9_000_000,
    });
    expect(result.period.cashFlow).toEqual({
      income: 4_500_000,
      expense: 4_500_000,
      transferFees: 0,
      financingIn: 0,
      financingOut: 1_000_000,
      investmentIn: 0,
      investmentOut: 0,
      inflow: 4_500_000,
      outflow: 5_500_000,
      net: -1_000_000,
    });
    expect(result.period.bills).toEqual({
      scheduled: 1_000_000,
      remaining: 0,
    });
    expect(elapsed).toBeLessThan(1_000);
  });

  it("builds the next bill from one ledger at scale", () => {
    const profile = reportScaleProfile();
    const started = performance.now();
    const next = nextBillSummary(profile, reportScaleToday);
    const elapsed = performance.now() - started;

    expect(next).toEqual({ kind: "none" });
    expect(elapsed).toBeLessThan(1_000);
  });
});
