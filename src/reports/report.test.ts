// @vitest-environment node
import { describe, expect, it } from "vitest";
import { moveReportPeriod, reportPeriod } from "../domain/calendar";
import { actualBalances } from "../domain/cash-flow";
import {
  reportAccount,
  reportExpense,
  reportFixtureToday,
  reportGold,
  reportGoldManualPrice,
  reportGoldOpening,
  reportIds,
  reportIncome,
  reportInstallment,
  reportLiability,
  reportLoanIn,
  reportPayment,
  reportProfile,
  reportRepayment,
  reportTransfer,
} from "./fixtures/report-profile";
import { reportSummary, type ReportBucket, type ReportSummary } from "./report";

function buckets(summary: ReportSummary): ReportBucket[] {
  if (!summary.period.buckets) throw new Error("Buckets unavailable");
  return summary.period.buckets;
}

function bucketSum(
  rows: readonly ReportBucket[],
  key: keyof Omit<ReportBucket, "date">,
): number {
  return rows.reduce((total, row) => total + row[key], 0);
}

function expectBucketTotals(summary: ReportSummary) {
  const rows = buckets(summary);
  const flow = summary.period.cashFlow;
  if (!flow) throw new Error("Cash flow unavailable");
  for (const key of [
    "income",
    "expense",
    "financingIn",
    "financingOut",
    "investmentIn",
    "investmentOut",
    "transferFees",
    "inflow",
    "outflow",
    "net",
  ] as const) {
    expect(bucketSum(rows, key)).toBe(flow[key]);
  }
}

describe("report selectors", () => {
  it("reconciles the spec example and keeps today separate from the period", () => {
    const profile = reportProfile();
    const december = reportPeriod("monthly", reportFixtureToday);
    const result = reportSummary(profile, december, reportFixtureToday);

    expect(result.today).toEqual({
      date: "2026-12-15",
      actualBalance: 6_100_000,
      activeObligations: 800_000,
      balanceAfterObligations: 5_300_000,
    });
    expect(result.period.cashFlow).toEqual({
      income: 5_000_000,
      expense: 500_000,
      transferFees: 0,
      financingIn: 0,
      financingOut: 400_000,
      investmentIn: 0,
      investmentOut: 0,
      inflow: 5_000_000,
      outflow: 900_000,
      net: 4_100_000,
    });
    expect(result.period.bills).toEqual({
      scheduled: 400_000,
      remaining: 0,
    });
    expect(result.period.categories).toEqual([
      {
        categoryId: reportIds.foodCategory,
        name: "Makanan & minuman",
        archived: false,
        amount: 500_000,
        percent: 100,
      },
    ]);
    expect(result.period.navigation).toEqual({
      previous: reportPeriod("monthly", "2026-11-15"),
      next: reportPeriod("monthly", "2027-01-15"),
      current: december,
    });
    expect(buckets(result)).toHaveLength(31);
    expect(buckets(result)[0]?.date).toBe("2026-12-01");
    expect(buckets(result).at(-1)?.date).toBe("2026-12-31");
    expectBucketTotals(result);

    const january = moveReportPeriod(december, 1);
    const next = reportSummary(profile, january, reportFixtureToday);
    expect(next.today).toEqual(result.today);
    expect(next.period.cashFlow).toMatchObject({
      income: 0,
      expense: 0,
      financingOut: 0,
      net: 0,
    });
    expect(next.period.bills).toEqual({
      scheduled: 400_000,
      remaining: 400_000,
    });
    expect(next.period.categories).toEqual([]);
    expect(buckets(next)).toHaveLength(31);
    expectBucketTotals(next);
    expect(result.overflow).toEqual({
      actualBalance: false,
      activeObligations: false,
      balanceAfterObligations: false,
      cashFlow: false,
      buckets: false,
      bills: false,
      billsScheduled: false,
      billsRemaining: false,
      categories: false,
    });
  });

  it("applies the today cutoff to cash, bills, and active obligations", () => {
    const today = "2026-12-04";
    const profile = reportProfile({}, today);
    const december = reportPeriod("monthly", today);
    const result = reportSummary(profile, december, today);

    expect(result.today).toEqual({
      date: "2026-12-04",
      actualBalance: 6_500_000,
      activeObligations: 1_200_000,
      balanceAfterObligations: 5_300_000,
    });
    expect(result.period.cashFlow).toEqual({
      income: 5_000_000,
      expense: 500_000,
      transferFees: 0,
      financingIn: 0,
      financingOut: 0,
      investmentIn: 0,
      investmentOut: 0,
      inflow: 5_000_000,
      outflow: 500_000,
      net: 4_500_000,
    });
    expect(result.period.bills).toEqual({
      scheduled: 400_000,
      remaining: 400_000,
    });
    expect(result.period.categories).toEqual([
      {
        categoryId: reportIds.foodCategory,
        name: "Makanan & minuman",
        archived: false,
        amount: 500_000,
        percent: 100,
      },
    ]);
    expect(buckets(result).every((row) => row.financingOut === 0)).toBe(true);
    expectBucketTotals(result);

    const january = reportSummary(
      profile,
      moveReportPeriod(december, 1),
      today,
    );
    expect(january.today).toEqual(result.today);
    expect(january.period.cashFlow).toMatchObject({ net: 0 });
    expect(january.period.bills).toEqual({
      scheduled: 400_000,
      remaining: 400_000,
    });
  });

  it("AC09 pays a January bill in December without changing the actual balance", () => {
    const account = "00000000-0000-4000-8000-000000000501";
    const liability = "00000000-0000-4000-8000-000000000502";
    const installment = "00000000-0000-4000-8000-000000000503";
    const repayment = "00000000-0000-4000-8000-000000000504";
    const payment = "00000000-0000-4000-8000-000000000505";
    const profile = reportProfile({
      accounts: [reportAccount(account, "BCA", "2026-12-01", 1_000_000)],
      transactions: [
        reportRepayment(repayment, account, liability, 400_000, "2026-12-20"),
      ],
      categories: [],
      liabilities: [
        reportLiability(liability, {
          kind: "paylater",
          origin: "new",
          party: "SPayLater",
          title: "Belanja",
          recordedDate: "2026-12-01",
          totalDue: 400_000,
          term: 1,
          firstDueDate: "2027-01-05",
        }),
      ],
      installments: [
        reportInstallment(installment, liability, 1, "2027-01-05", 400_000),
      ],
      payments: [reportPayment(payment, liability, repayment, "2026-12-20")],
      goldOpenings: [],
      goldManualPrices: [],
    });
    const today = "2026-12-31";
    const december = reportSummary(
      profile,
      reportPeriod("monthly", today),
      today,
    );
    const january = reportSummary(
      profile,
      moveReportPeriod(reportPeriod("monthly", today), 1),
      today,
    );

    expect(december.today.actualBalance).toBe(600_000);
    expect(december.period.cashFlow).toMatchObject({
      financingIn: 0,
      financingOut: 400_000,
      inflow: 0,
      outflow: 400_000,
      net: -400_000,
    });
    expect(december.period.bills).toEqual({ scheduled: 0, remaining: 0 });
    expect(january.today.actualBalance).toBe(600_000);
    expect(january.period.cashFlow).toMatchObject({
      financingIn: 0,
      financingOut: 0,
      net: 0,
    });
    expect(january.period.bills).toEqual({
      scheduled: 400_000,
      remaining: 0,
    });
    expect(january.period.categories).toEqual([]);
    expect(december.today).toEqual(january.today);
  });

  it("uses daily points for weekly and monthly periods and monthly points for a year", () => {
    const account = "00000000-0000-4000-8000-000000000601";
    const profile = reportProfile({
      accounts: [reportAccount(account, "BCA", "2026-12-01", 0)],
      transactions: [
        reportIncome(
          "00000000-0000-4000-8000-000000000602",
          account,
          reportIds.incomeCategory,
          1_000,
          "2028-02-01",
        ),
        reportIncome(
          "00000000-0000-4000-8000-000000000603",
          account,
          reportIds.incomeCategory,
          2_000,
          "2028-02-29",
        ),
        reportIncome(
          "00000000-0000-4000-8000-000000000604",
          account,
          reportIds.incomeCategory,
          300,
          "2026-12-28",
        ),
        reportIncome(
          "00000000-0000-4000-8000-000000000605",
          account,
          reportIds.incomeCategory,
          700,
          "2027-01-03",
        ),
      ],
      liabilities: [],
      installments: [],
      payments: [],
      goldOpenings: [],
      goldManualPrices: [],
    });

    const february = reportSummary(
      profile,
      reportPeriod("monthly", "2028-02-10"),
      "2028-12-31",
    );
    expect(buckets(february)).toHaveLength(29);
    expect(buckets(february)[0]?.date).toBe("2028-02-01");
    expect(buckets(february).at(-1)?.date).toBe("2028-02-29");
    expect(february.period.cashFlow?.income).toBe(3_000);
    expectBucketTotals(february);

    const year = reportSummary(
      profile,
      reportPeriod("yearly", "2028-06-01"),
      "2028-12-31",
    );
    expect(buckets(year)).toHaveLength(12);
    expect(buckets(year).map((row) => row.date)).toEqual(
      Array.from(
        { length: 12 },
        (_, index) => `2028-${String(index + 1).padStart(2, "0")}-01`,
      ),
    );
    expect(buckets(year)[1]?.income).toBe(3_000);
    expectBucketTotals(year);

    const week = reportSummary(
      profile,
      reportPeriod("weekly", "2027-01-01"),
      "2028-12-31",
    );
    expect(week.period.period).toEqual({
      kind: "weekly",
      start: "2026-12-28",
      end: "2027-01-03",
    });
    expect(buckets(week)).toHaveLength(7);
    expect(week.period.cashFlow?.income).toBe(1_000);
    expect(buckets(week)[0]?.income).toBe(300);
    expect(buckets(week).at(-1)?.income).toBe(700);
    expectBucketTotals(week);

    const empty = reportSummary(
      profile,
      reportPeriod("monthly", "2029-02-10"),
      "2028-12-31",
    );
    expect(buckets(empty)).toHaveLength(28);
    expect(empty.period.cashFlow).toEqual({
      income: 0,
      expense: 0,
      transferFees: 0,
      financingIn: 0,
      financingOut: 0,
      investmentIn: 0,
      investmentOut: 0,
      inflow: 0,
      outflow: 0,
      net: 0,
    });
    expect(buckets(empty).every((row) => row.net === 0)).toBe(true);
    expect(empty.period.bills).toEqual({ scheduled: 0, remaining: 0 });
    expect(empty.period.categories).toEqual([]);
  });

  it("recomputes the remaining schedule after a partial payment and its correction", () => {
    const account = "00000000-0000-4000-8000-000000000701";
    const liability = "00000000-0000-4000-8000-000000000702";
    const installment = "00000000-0000-4000-8000-000000000703";
    const repayment = "00000000-0000-4000-8000-000000000704";
    const payment = "00000000-0000-4000-8000-000000000705";
    const today = "2027-01-20";

    function scenario(paid: number) {
      return reportProfile({
        accounts: [reportAccount(account, "BCA", "2026-12-01", 1_000_000)],
        transactions: [
          reportRepayment(repayment, account, liability, paid, "2027-01-10"),
        ],
        categories: [],
        liabilities: [
          reportLiability(liability, {
            kind: "paylater",
            origin: "new",
            party: "SPayLater",
            title: "Belanja",
            recordedDate: "2026-12-01",
            totalDue: 400_000,
            term: 1,
            firstDueDate: "2027-01-05",
          }),
        ],
        installments: [
          reportInstallment(installment, liability, 1, "2027-01-05", 400_000),
        ],
        payments: [reportPayment(payment, liability, repayment, "2027-01-10")],
        goldOpenings: [],
        goldManualPrices: [],
      });
    }

    const partial = reportSummary(
      scenario(150_000),
      reportPeriod("monthly", today),
      today,
    );
    expect(partial.period.bills).toEqual({
      scheduled: 400_000,
      remaining: 250_000,
    });
    expect(partial.today).toMatchObject({
      actualBalance: 850_000,
      activeObligations: 250_000,
      balanceAfterObligations: 600_000,
    });
    expect(partial.period.cashFlow?.financingOut).toBe(150_000);

    const corrected = reportSummary(
      scenario(200_000),
      reportPeriod("monthly", today),
      today,
    );
    expect(corrected.period.bills).toEqual({
      scheduled: 400_000,
      remaining: 200_000,
    });
    expect(corrected.today).toMatchObject({
      actualBalance: 800_000,
      activeObligations: 200_000,
      balanceAfterObligations: 600_000,
    });
    expect(corrected.period.cashFlow?.financingOut).toBe(200_000);
  });

  it("counts transfer fees once in the admin category and keeps archived references", () => {
    const source = "00000000-0000-4000-8000-000000000801";
    const target = "00000000-0000-4000-8000-000000000802";
    const profile = reportProfile({
      accounts: [
        reportAccount(source, "BCA", "2026-12-01", 1_000_000),
        reportAccount(target, "Tunai", "2026-12-01", 0),
      ],
      transactions: [
        reportTransfer(
          "00000000-0000-4000-8000-000000000803",
          source,
          target,
          500_000,
          2_500,
          "2026-12-10",
        ),
        reportExpense(
          "00000000-0000-4000-8000-000000000804",
          source,
          reportIds.archivedCategory,
          100_000,
          "2026-12-11",
        ),
      ],
      liabilities: [],
      installments: [],
      payments: [],
      goldOpenings: [],
      goldManualPrices: [],
    });
    const result = reportSummary(
      profile,
      reportPeriod("monthly", reportFixtureToday),
      reportFixtureToday,
    );

    expect(result.period.cashFlow).toMatchObject({
      income: 0,
      expense: 102_500,
      transferFees: 2_500,
      inflow: 0,
      outflow: 102_500,
      net: -102_500,
    });
    expect(result.today.actualBalance).toBe(897_500);
    expect(result.period.categories).toEqual([
      {
        categoryId: reportIds.archivedCategory,
        name: "Transportasi",
        archived: true,
        amount: 100_000,
        percent: 97.56,
      },
      {
        categoryId: reportIds.adminCategory,
        name: "Biaya admin",
        archived: false,
        amount: 2_500,
        percent: 2.44,
      },
    ]);
    expect(
      result.period.categories?.reduce((total, row) => total + row.amount, 0),
    ).toBe(result.period.cashFlow?.expense);
  });

  it("moves gold buys and sales to investing without touching cash from valuations or openings", () => {
    const account = "00000000-0000-4000-8000-000000000901";
    const parts = {
      accounts: [reportAccount(account, "BCA", "2026-12-01", 5_000_000)],
      transactions: [
        reportGold(
          "00000000-0000-4000-8000-000000000902",
          "gold_buy",
          account,
          2_000_000,
          "2026-12-10",
          { brand: "ANTAM", weightUnits: 10_000, pricePerGram: 2_000_000 },
        ),
        reportGold(
          "00000000-0000-4000-8000-000000000903",
          "gold_sell",
          account,
          1_500_000,
          "2026-12-15",
          { brand: "ANTAM", weightUnits: 5_000, pricePerGram: 3_000_000 },
        ),
      ],
      liabilities: [],
      installments: [],
      payments: [],
    };
    const withoutGold = reportProfile({
      ...parts,
      goldOpenings: [],
      goldManualPrices: [],
    });
    const withGold = reportProfile({
      ...parts,
      goldOpenings: [
        reportGoldOpening(
          "00000000-0000-4000-8000-000000000904",
          "ANTAM",
          10_000,
          1_000_000,
        ),
      ],
      goldManualPrices: [
        reportGoldManualPrice(
          "00000000-0000-4000-8000-000000000905",
          "ANTAM",
          "2026-12-15",
          2_200_000,
        ),
      ],
    });
    const today = "2026-12-31";
    const result = reportSummary(
      withGold,
      reportPeriod("monthly", today),
      today,
    );

    expect(result.period.cashFlow).toMatchObject({
      income: 0,
      expense: 0,
      financingIn: 0,
      financingOut: 0,
      investmentIn: 1_500_000,
      investmentOut: 2_000_000,
      inflow: 1_500_000,
      outflow: 2_000_000,
      net: -500_000,
    });
    expect(result.today.actualBalance).toBe(4_500_000);
    expect(result.period.categories).toEqual([]);
    expect(result.today).toEqual(
      reportSummary(withoutGold, reportPeriod("monthly", today), today).today,
    );
  });

  it("leaves existing debts and PayLater recordings out of new cash flow", () => {
    const account = "00000000-0000-4000-8000-000000000a01";
    const existing = "00000000-0000-4000-8000-000000000a02";
    const paylater = "00000000-0000-4000-8000-000000000a03";
    const debt = "00000000-0000-4000-8000-000000000a04";
    const profile = reportProfile({
      accounts: [reportAccount(account, "BCA", "2026-12-01", 0)],
      transactions: [
        reportLoanIn(
          "00000000-0000-4000-8000-000000000a05",
          account,
          debt,
          500_000,
          "2026-12-05",
        ),
      ],
      categories: [],
      liabilities: [
        reportLiability(existing, {
          kind: "debt",
          origin: "existing",
          party: "Bank lama",
          title: "Utang lama",
          recordedDate: "2026-12-02",
          totalDue: 600_000,
          term: 2,
          firstDueDate: "2026-12-10",
        }),
        reportLiability(paylater, {
          kind: "paylater",
          origin: "new",
          party: "SPayLater",
          title: "Belanja PayLater",
          recordedDate: "2026-12-03",
          totalDue: 300_000,
          term: 1,
          firstDueDate: "2027-01-10",
        }),
        reportLiability(debt, {
          kind: "debt",
          origin: "new",
          party: "Koperasi",
          title: "Pinjaman cair",
          recordedDate: "2026-12-05",
          totalDue: 500_000,
          term: 1,
          firstDueDate: "2026-12-20",
        }),
      ],
      installments: [
        reportInstallment(
          "00000000-0000-4000-8000-000000000a06",
          existing,
          1,
          "2026-12-10",
          300_000,
        ),
        reportInstallment(
          "00000000-0000-4000-8000-000000000a07",
          existing,
          2,
          "2027-01-10",
          300_000,
        ),
        reportInstallment(
          "00000000-0000-4000-8000-000000000a08",
          paylater,
          1,
          "2027-01-10",
          300_000,
        ),
        reportInstallment(
          "00000000-0000-4000-8000-000000000a09",
          debt,
          1,
          "2026-12-20",
          500_000,
        ),
      ],
      payments: [],
      goldOpenings: [],
      goldManualPrices: [],
    });
    const result = reportSummary(
      profile,
      reportPeriod("monthly", reportFixtureToday),
      reportFixtureToday,
    );

    expect(result.period.cashFlow).toMatchObject({
      financingIn: 500_000,
      financingOut: 0,
      inflow: 500_000,
      outflow: 0,
      net: 500_000,
    });
    expect(result.period.bills).toEqual({
      scheduled: 800_000,
      remaining: 800_000,
    });
    expect(result.today).toMatchObject({
      actualBalance: 500_000,
      activeObligations: 1_400_000,
      balanceAfterObligations: -900_000,
    });
  });

  it("isolates overflow so other valid figures remain available", () => {
    const max = Number.MAX_SAFE_INTEGER;
    const overflowToday = reportSummary(
      reportProfile({
        accounts: [
          reportAccount(
            "00000000-0000-4000-8000-000000000b01",
            "A",
            "2026-12-01",
            max,
          ),
          reportAccount(
            "00000000-0000-4000-8000-000000000b02",
            "B",
            "2026-12-01",
            max,
          ),
        ],
        transactions: [],
        categories: [],
        liabilities: [],
        installments: [],
        payments: [],
        goldOpenings: [],
        goldManualPrices: [],
      }),
      reportPeriod("monthly", reportFixtureToday),
      reportFixtureToday,
    );

    expect(overflowToday.today.actualBalance).toBeNull();
    expect(overflowToday.overflow.actualBalance).toBe(true);
    expect(overflowToday.today.activeObligations).toBe(0);
    expect(overflowToday.today.balanceAfterObligations).toBeNull();
    expect(overflowToday.period.cashFlow).toMatchObject({ net: 0 });
    expect(overflowToday.overflow.cashFlow).toBe(false);
    expect(overflowToday.period.bills).toEqual({
      scheduled: 0,
      remaining: 0,
    });
    expect(overflowToday.period.categories).toEqual([]);

    const account = "00000000-0000-4000-8000-000000000b03";
    const overflowFlow = reportSummary(
      reportProfile({
        accounts: [reportAccount(account, "BCA", "2026-12-01", 0)],
        transactions: [
          reportIncome(
            "00000000-0000-4000-8000-000000000b04",
            account,
            reportIds.incomeCategory,
            max,
            "2026-12-01",
          ),
          reportIncome(
            "00000000-0000-4000-8000-000000000b05",
            account,
            reportIds.incomeCategory,
            max,
            "2026-12-02",
          ),
          reportExpense(
            "00000000-0000-4000-8000-000000000b06",
            account,
            reportIds.foodCategory,
            max,
            "2026-12-03",
          ),
        ],
        liabilities: [],
        installments: [],
        payments: [],
        goldOpenings: [],
        goldManualPrices: [],
      }),
      reportPeriod("monthly", reportFixtureToday),
      reportFixtureToday,
    );

    expect(overflowFlow.today.actualBalance).toBe(max);
    expect(overflowFlow.overflow.actualBalance).toBe(false);
    expect(overflowFlow.period.cashFlow).toBeNull();
    expect(overflowFlow.overflow.cashFlow).toBe(true);
    expect(overflowFlow.period.buckets).not.toBeNull();
    expect(buckets(overflowFlow)[0]?.income).toBe(max);
    expect(buckets(overflowFlow)[1]?.income).toBe(max);
    expect(buckets(overflowFlow)[2]?.expense).toBe(max);
    expect(overflowFlow.overflow.buckets).toBe(false);
    expect(overflowFlow.period.categories).toEqual([
      {
        categoryId: reportIds.foodCategory,
        name: "Makanan & minuman",
        archived: false,
        amount: max,
        percent: 100,
      },
    ]);
    expect(overflowFlow.overflow.categories).toBe(false);
    expect(overflowFlow.period.bills).toEqual({
      scheduled: 0,
      remaining: 0,
    });
  });

  it("keeps valid obligations and cash when the period bill total overflows", () => {
    const max = Number.MAX_SAFE_INTEGER;
    const account = "00000000-0000-4000-8000-000000000e01";
    const liability = "00000000-0000-4000-8000-000000000e02";
    const firstRepayment = "00000000-0000-4000-8000-000000000e03";
    const secondRepayment = "00000000-0000-4000-8000-000000000e04";
    const profile = reportProfile({
      accounts: [reportAccount(account, "BCA", "2026-12-01", max)],
      transactions: [
        reportRepayment(firstRepayment, account, liability, max, "2026-12-05"),
        reportRepayment(secondRepayment, account, liability, max, "2026-12-06"),
      ],
      categories: [],
      liabilities: [
        reportLiability(liability, {
          kind: "paylater",
          origin: "new",
          party: "SPayLater",
          title: "Belanja",
          recordedDate: "2026-12-01",
          totalDue: max,
          term: 2,
          firstDueDate: "2026-12-05",
        }),
      ],
      installments: [
        reportInstallment(
          "00000000-0000-4000-8000-000000000e05",
          liability,
          1,
          "2026-12-05",
          max,
        ),
        reportInstallment(
          "00000000-0000-4000-8000-000000000e06",
          liability,
          2,
          "2026-12-20",
          max,
        ),
      ],
      payments: [
        reportPayment(
          "00000000-0000-4000-8000-000000000e07",
          liability,
          firstRepayment,
          "2026-12-05",
        ),
        reportPayment(
          "00000000-0000-4000-8000-000000000e08",
          liability,
          secondRepayment,
          "2026-12-06",
        ),
      ],
      goldOpenings: [],
      goldManualPrices: [],
    });
    const today = reportFixtureToday;
    const december = reportSummary(
      profile,
      reportPeriod("monthly", today),
      today,
    );

    expect(december.today).toEqual({
      date: today,
      actualBalance: -max,
      activeObligations: 0,
      balanceAfterObligations: -max,
    });
    expect(december.period.bills).toEqual({ scheduled: null, remaining: 0 });
    expect(december.overflow).toMatchObject({
      activeObligations: false,
      balanceAfterObligations: false,
      bills: true,
      billsScheduled: true,
      billsRemaining: false,
    });

    const january = reportSummary(
      profile,
      moveReportPeriod(reportPeriod("monthly", today), 1),
      today,
    );
    expect(january.today).toEqual(december.today);
    expect(january.period.bills).toEqual({ scheduled: 0, remaining: 0 });
  });

  it("keeps valid period bills when active obligations overflow", () => {
    const max = Number.MAX_SAFE_INTEGER;
    const account = "00000000-0000-4000-8000-000000000f01";
    const liability = "00000000-0000-4000-8000-000000000f02";
    const profile = reportProfile({
      accounts: [reportAccount(account, "BCA", "2026-12-01", 0)],
      transactions: [],
      categories: [],
      liabilities: [
        reportLiability(liability, {
          kind: "paylater",
          origin: "new",
          party: "SPayLater",
          title: "Belanja",
          recordedDate: "2026-12-01",
          totalDue: max,
          term: 2,
          firstDueDate: "2026-12-10",
        }),
      ],
      installments: [
        reportInstallment(
          "00000000-0000-4000-8000-000000000f03",
          liability,
          1,
          "2026-12-10",
          max,
        ),
        reportInstallment(
          "00000000-0000-4000-8000-000000000f04",
          liability,
          2,
          "2027-02-10",
          1,
        ),
      ],
      payments: [],
      goldOpenings: [],
      goldManualPrices: [],
    });
    const today = reportFixtureToday;
    const december = reportSummary(
      profile,
      reportPeriod("monthly", today),
      today,
    );

    expect(december.today).toEqual({
      date: today,
      actualBalance: 0,
      activeObligations: null,
      balanceAfterObligations: null,
    });
    expect(december.period.bills).toEqual({
      scheduled: max,
      remaining: max,
    });
    expect(december.overflow).toMatchObject({
      activeObligations: true,
      balanceAfterObligations: false,
      bills: false,
      billsScheduled: false,
      billsRemaining: false,
    });

    const januaryPeriod = moveReportPeriod(reportPeriod("monthly", today), 1);
    const january = reportSummary(profile, januaryPeriod, today);
    const february = reportSummary(
      profile,
      moveReportPeriod(januaryPeriod, 1),
      today,
    );
    expect(january.today).toEqual(december.today);
    expect(february.today).toEqual(december.today);
    expect(january.period.bills).toEqual({ scheduled: 0, remaining: 0 });
    expect(february.period.bills).toEqual({ scheduled: 1, remaining: 1 });
  });

  it("keeps every valid today value across period changes", () => {
    const profile = reportProfile();
    const today = reportFixtureToday;
    const monthly = reportPeriod("monthly", today);
    const expected = reportSummary(profile, monthly, today).today;

    for (const period of [
      reportPeriod("weekly", today),
      reportPeriod("yearly", today),
      moveReportPeriod(monthly, -1),
      moveReportPeriod(monthly, 1),
    ]) {
      expect(reportSummary(profile, period, today).today).toEqual(expected);
    }
  });

  it("reconciles the full history with every account balance", () => {
    const source = "00000000-0000-4000-8000-000000000c01";
    const target = "00000000-0000-4000-8000-000000000c02";
    const liability = "00000000-0000-4000-8000-000000000c03";
    const repayment = "00000000-0000-4000-8000-000000000c04";
    const today = "2028-12-31";
    const profile = reportProfile(
      {
        accounts: [
          reportAccount(source, "BCA", "2028-01-01", 1_000_000),
          reportAccount(target, "Tunai", "2028-01-01", 500_000),
        ],
        transactions: [
          reportIncome(
            "00000000-0000-4000-8000-000000000c05",
            source,
            reportIds.incomeCategory,
            2_000_000,
            "2028-01-02",
          ),
          reportExpense(
            "00000000-0000-4000-8000-000000000c06",
            source,
            reportIds.foodCategory,
            300_000,
            "2028-01-03",
          ),
          reportTransfer(
            "00000000-0000-4000-8000-000000000c07",
            source,
            target,
            700_000,
            2_500,
            "2028-01-04",
          ),
          reportLoanIn(
            "00000000-0000-4000-8000-000000000c08",
            source,
            liability,
            1_000_000,
            "2028-02-01",
          ),
          reportRepayment(repayment, source, liability, 200_000, "2028-03-01"),
          reportGold(
            "00000000-0000-4000-8000-000000000c09",
            "gold_buy",
            source,
            400_000,
            "2028-04-01",
            { brand: "ANTAM", weightUnits: 2_000, pricePerGram: 2_000_000 },
          ),
          reportGold(
            "00000000-0000-4000-8000-000000000c10",
            "gold_sell",
            target,
            100_000,
            "2028-05-01",
            { brand: "ANTAM", weightUnits: 1_000, pricePerGram: 1_000_000 },
          ),
        ],
        liabilities: [
          reportLiability(liability, {
            kind: "debt",
            origin: "new",
            party: "Koperasi",
            title: "Pinjaman",
            recordedDate: "2028-02-01",
            totalDue: 1_000_000,
            term: 1,
            firstDueDate: "2028-03-15",
          }),
        ],
        installments: [
          reportInstallment(
            "00000000-0000-4000-8000-000000000c11",
            liability,
            1,
            "2028-03-15",
            1_000_000,
          ),
        ],
        payments: [
          reportPayment(
            "00000000-0000-4000-8000-000000000c12",
            liability,
            repayment,
            "2028-03-01",
          ),
        ],
        goldOpenings: [
          reportGoldOpening(
            "00000000-0000-4000-8000-000000000c13",
            "ANTAM",
            2_000,
            1_000_000,
          ),
        ],
        goldManualPrices: [],
      },
      today,
    );
    const result = reportSummary(profile, reportPeriod("yearly", today), today);

    expect(result.today).toEqual({
      date: today,
      actualBalance: 3_697_500,
      activeObligations: 800_000,
      balanceAfterObligations: 2_897_500,
    });
    expect(result.period.cashFlow).toEqual({
      income: 2_000_000,
      expense: 302_500,
      transferFees: 2_500,
      financingIn: 1_000_000,
      financingOut: 200_000,
      investmentIn: 100_000,
      investmentOut: 400_000,
      inflow: 3_100_000,
      outflow: 902_500,
      net: 2_197_500,
    });
    expect(result.period.bills).toEqual({
      scheduled: 1_000_000,
      remaining: 800_000,
    });
    expect(buckets(result)).toHaveLength(12);
    expectBucketTotals(result);

    const balances = actualBalances(
      profile.accounts,
      profile.transactions,
      today,
    );
    expect(balances.byAccount.get(source)).toBe(2_397_500);
    expect(balances.byAccount.get(target)).toBe(1_300_000);
    expect(
      [...balances.byAccount.values()].reduce(
        (total, value) => total + value,
        0,
      ),
    ).toBe(result.today.actualBalance);
    expect(profile.balances.total).toBe(result.today.actualBalance);
    expect(result.period.cashFlow!.net).toBe(
      result.today.actualBalance! - 1_500_000,
    );
  });
});
