// @vitest-environment node
import { describe, expect, it } from "vitest";
import { reportPeriod } from "../domain/calendar";
import {
  reportAccount,
  reportFixtureToday,
  reportInstallment,
  reportLiability,
  reportProfile,
} from "./fixtures/report-profile";
import { nextBillSummary } from "./next-bill";
import { reportSummary } from "./report";

describe("next bill summary", () => {
  it("applies the report today cutoff to contracts and payments", () => {
    const today = "2026-12-04";
    const profile = reportProfile({}, today);
    const report = reportSummary(
      profile,
      reportPeriod("monthly", today),
      today,
    );
    expect(report.today.activeObligations).toBe(1_200_000);

    const next = nextBillSummary(profile, today);
    expect(next.kind).toBe("dated");
    if (next.kind !== "dated") throw new Error("Expected a dated bill");
    expect(next.bill.dueDate).toBe("2026-12-05");
    expect(next.bill.installmentRemaining).toBe(400_000);
    expect(next.bill.urgency).toBe("soon");
    expect(next.bill.summary.liability.id).toBe(
      "00000000-0000-4000-8000-000000000301",
    );
  });

  it("ignores contracts recorded after today and keeps future schedules of recorded contracts", () => {
    const account = "00000000-0000-4000-8000-000000000601";
    const current = "00000000-0000-4000-8000-000000000602";
    const future = "00000000-0000-4000-8000-000000000603";
    const profile = reportProfile({
      accounts: [reportAccount(account, "BCA", "2026-12-01", 2_000_000)],
      transactions: [],
      categories: [],
      liabilities: [
        reportLiability(current, {
          kind: "paylater",
          origin: "new",
          party: "SPayLater",
          title: "Belanja",
          recordedDate: "2026-12-01",
          totalDue: 400_000,
          term: 1,
          firstDueDate: "2027-01-05",
        }),
        reportLiability(future, {
          kind: "paylater",
          origin: "new",
          party: "SPayLater",
          title: "Nanti",
          recordedDate: "2026-12-10",
          totalDue: 500_000,
          term: 1,
          firstDueDate: "2026-12-06",
        }),
      ],
      installments: [
        reportInstallment(
          "00000000-0000-4000-8000-000000000604",
          current,
          1,
          "2027-01-05",
          400_000,
        ),
        reportInstallment(
          "00000000-0000-4000-8000-000000000605",
          future,
          1,
          "2026-12-06",
          500_000,
        ),
      ],
      payments: [],
    });
    const next = nextBillSummary(profile, "2026-12-04");
    expect(next.kind).toBe("dated");
    if (next.kind !== "dated") throw new Error("Expected a dated bill");
    expect(next.bill.summary.liability.id).toBe(current);
    expect(next.bill.dueDate).toBe("2027-01-05");
  });

  it("keeps overdue and nearest-due priority and falls back to no-due debt", () => {
    const overdue = "00000000-0000-4000-8000-000000000701";
    const soon = "00000000-0000-4000-8000-000000000702";
    const noDue = "00000000-0000-4000-8000-000000000703";
    const profile = reportProfile({
      accounts: [
        reportAccount(
          "00000000-0000-4000-8000-000000000708",
          "BCA",
          "2026-12-01",
          2_000_000,
        ),
      ],
      transactions: [],
      categories: [],
      liabilities: [
        reportLiability(overdue, {
          kind: "paylater",
          origin: "new",
          party: "A",
          title: "Telat",
          recordedDate: "2026-12-01",
          totalDue: 100_000,
          term: 1,
          firstDueDate: "2026-12-01",
        }),
        reportLiability(soon, {
          kind: "paylater",
          origin: "new",
          party: "B",
          title: "Dekat",
          recordedDate: "2026-12-01",
          totalDue: 200_000,
          term: 1,
          firstDueDate: "2026-12-06",
        }),
      ],
      installments: [
        reportInstallment(
          "00000000-0000-4000-8000-000000000704",
          overdue,
          1,
          "2026-12-01",
          100_000,
        ),
        reportInstallment(
          "00000000-0000-4000-8000-000000000705",
          soon,
          1,
          "2026-12-06",
          200_000,
        ),
      ],
      payments: [],
    });
    const overdueNext = nextBillSummary(profile, reportFixtureToday);
    expect(overdueNext.kind).toBe("dated");
    if (overdueNext.kind !== "dated") throw new Error("Expected a dated bill");
    expect(overdueNext.bill.summary.liability.id).toBe(overdue);
    expect(overdueNext.bill.urgency).toBe("overdue");

    const noDueProfile = reportProfile({
      accounts: [
        reportAccount(
          "00000000-0000-4000-8000-000000000709",
          "BCA",
          "2026-12-01",
          2_000_000,
        ),
      ],
      transactions: [],
      categories: [],
      liabilities: [
        reportLiability(noDue, {
          kind: "debt",
          origin: "existing",
          party: "C",
          title: "Tanpa tempo",
          recordedDate: "2026-12-01",
          totalDue: 300_000,
          term: 1,
          firstDueDate: null,
        }),
      ],
      installments: [
        reportInstallment(
          "00000000-0000-4000-8000-000000000706",
          noDue,
          1,
          null,
          300_000,
        ),
      ],
      payments: [],
    });
    expect(nextBillSummary(noDueProfile, reportFixtureToday)).toEqual({
      kind: "noDue",
      total: 300_000,
      count: 1,
    });
  });
});
