// @vitest-environment node
import { expect, it } from "vitest";
import {
  addCalendarDays,
  addCalendarMonths,
  assertCalendarDate,
  moveReportPeriod,
  msUntilNextJakartaMidnight,
  reportPeriod,
  todayInJakarta,
} from "./calendar";

it("rolls over at Jakarta midnight even when UTC is still on the prior date", () => {
  expect(todayInJakarta(new Date("2026-12-31T16:59:59.999Z"))).toBe(
    "2026-12-31",
  );
  expect(todayInJakarta(new Date("2026-12-31T17:00:00.000Z"))).toBe(
    "2027-01-01",
  );
});

it("measures the milliseconds until the next Jakarta midnight", () => {
  // 23:59:59.999 WIB on 31 Dec 2026 is 1 ms before the year rolls over.
  expect(msUntilNextJakartaMidnight(new Date("2026-12-31T16:59:59.999Z"))).toBe(
    1,
  );
  // Exactly midnight WIB starts a full Jakarta day.
  expect(msUntilNextJakartaMidnight(new Date("2026-12-31T17:00:00.000Z"))).toBe(
    24 * 60 * 60 * 1000,
  );
  // 10:00 WIB is 14 hours before midnight, whatever the device timezone is.
  expect(msUntilNextJakartaMidnight(new Date("2026-12-15T03:00:00.000Z"))).toBe(
    14 * 60 * 60 * 1000,
  );
});

it("navigates inclusive Monday–Sunday periods across years", () => {
  const week = reportPeriod("weekly", "2027-01-01");
  expect(week).toEqual({
    kind: "weekly",
    start: "2026-12-28",
    end: "2027-01-03",
  });
  expect(moveReportPeriod(week, -1)).toEqual({
    kind: "weekly",
    start: "2026-12-21",
    end: "2026-12-27",
  });
  expect(moveReportPeriod(week, 1)).toEqual({
    kind: "weekly",
    start: "2027-01-04",
    end: "2027-01-10",
  });
});

it("handles calendar months, leap years and movement between report years", () => {
  expect(reportPeriod("monthly", "2028-02-29")).toEqual({
    kind: "monthly",
    start: "2028-02-01",
    end: "2028-02-29",
  });
  expect(moveReportPeriod(reportPeriod("monthly", "2026-12-31"), 1)).toEqual({
    kind: "monthly",
    start: "2027-01-01",
    end: "2027-01-31",
  });
  expect(moveReportPeriod(reportPeriod("yearly", "2027-01-01"), -1)).toEqual({
    kind: "yearly",
    start: "2026-01-01",
    end: "2026-12-31",
  });
  expect(addCalendarMonths("2028-01-31", 1)).toBe("2028-02-29");
  expect(addCalendarMonths("2026-01-31", 1)).toBe("2026-02-28");
  expect(addCalendarMonths("2028-01-31", 2)).toBe("2028-03-31");
  expect(addCalendarDays("0099-12-31", 1)).toBe("0100-01-01");
});

it.each([
  "2027-02-29",
  "2026-04-31",
  "2026-13-01",
  "2026-00-01",
  "0000-01-01",
  "2026-1-01",
])("rejects invalid calendar date %s", (date) => {
  expect(() => assertCalendarDate(date)).toThrow(RangeError);
});
