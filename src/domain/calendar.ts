import { utc } from "@date-fns/utc";
import {
  addDays,
  addMonths,
  endOfISOWeek,
  endOfMonth,
  endOfYear,
  startOfISOWeek,
  startOfMonth,
  startOfYear,
} from "date-fns";

export type PeriodKind = "weekly" | "monthly" | "yearly";
export interface DateRange {
  start: string;
  end: string;
}
export interface ReportPeriod extends DateRange {
  kind: PeriodKind;
}

const utcContext = { in: utc };

const jakartaDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  era: "short",
  month: "2-digit",
  day: "2-digit",
});

function utcDate(year: number, month: number, day: number): Date {
  // setUTCFullYear also handles years 0001–0099 as written.
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function asCalendarDate(date: Date): string {
  const year = date.getUTCFullYear();
  if (!Number.isFinite(year) || year < 1 || year > 9999) {
    throw new RangeError("Tanggal harus berada antara tahun 0001 dan 9999.");
  }
  return date.toISOString().slice(0, 10);
}

function parseDate(input: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  if (!match) throw new RangeError("Gunakan tanggal YYYY-MM-DD.");
  const [, year, month, day] = match;
  const date = utcDate(Number(year), Number(month) - 1, Number(day));
  if (asCalendarDate(date) !== input)
    throw new RangeError("Tanggal kalender tidak valid.");
  return date;
}

export function assertCalendarDate(date: string): void {
  parseDate(date);
}

export function todayInJakarta(now: Date): string {
  const parts = jakartaDate.formatToParts(now);
  if (parts.find(({ type }) => type === "era")?.value !== "AD") {
    throw new RangeError("Tanggal harus berada antara tahun 0001 dan 9999.");
  }
  const year = parts
    .find(({ type }) => type === "year")
    ?.value.padStart(4, "0");
  const month = parts.find(({ type }) => type === "month")?.value;
  const day = parts.find(({ type }) => type === "day")?.value;
  const result = `${year}-${month}-${day}`;
  assertCalendarDate(result);
  return result;
}

export function addCalendarDays(input: string, days: number): string {
  if (!Number.isSafeInteger(days))
    throw new RangeError("Jumlah hari harus integer.");
  return asCalendarDate(addDays(parseDate(input), days, utcContext));
}

export function addCalendarMonths(input: string, months: number): string {
  if (!Number.isSafeInteger(months))
    throw new RangeError("Jumlah bulan harus integer.");
  return asCalendarDate(addMonths(parseDate(input), months, utcContext));
}

export function reportPeriod(kind: PeriodKind, anchor: string): ReportPeriod {
  const date = parseDate(anchor);
  if (kind === "weekly") {
    return {
      kind,
      start: asCalendarDate(startOfISOWeek(date, utcContext)),
      end: asCalendarDate(endOfISOWeek(date, utcContext)),
    };
  }
  if (kind === "yearly") {
    return {
      kind,
      start: asCalendarDate(startOfYear(date, utcContext)),
      end: asCalendarDate(endOfYear(date, utcContext)),
    };
  }
  return {
    kind,
    start: asCalendarDate(startOfMonth(date, utcContext)),
    end: asCalendarDate(endOfMonth(date, utcContext)),
  };
}

export function moveReportPeriod(
  period: ReportPeriod,
  direction: -1 | 1,
): ReportPeriod {
  const anchor =
    period.kind === "weekly"
      ? addCalendarDays(period.start, direction * 7)
      : addCalendarMonths(
          period.start,
          period.kind === "monthly" ? direction : direction * 12,
        );
  return reportPeriod(period.kind, anchor);
}

export function assertDateRange({ start, end }: DateRange): void {
  assertCalendarDate(start);
  assertCalendarDate(end);
  if (start > end)
    throw new RangeError(
      "Awal periode harus sebelum atau sama dengan akhirnya.",
    );
}

export function withinRange(date: string, { start, end }: DateRange): boolean {
  return date >= start && date <= end;
}
