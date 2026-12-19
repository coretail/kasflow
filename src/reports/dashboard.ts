import type { PeriodKind, ReportPeriod } from "../domain/calendar";

export const periodKindLabels: Record<PeriodKind, string> = {
  weekly: "Mingguan",
  monthly: "Bulanan",
  yearly: "Tahunan",
};

const monthLong = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

const dayMonthYear = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const monthShort = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  month: "short",
});

const dayMonth = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});

const percentFormat = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 2,
});

const compactMillions = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 1,
});

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

interface DateParts {
  day: string;
  month: string;
  year: string;
}

function dateParts(date: string): DateParts {
  const parts = dayMonthYear.formatToParts(utcDate(date));
  return {
    day: parts.find(({ type }) => type === "day")?.value ?? "",
    month: parts.find(({ type }) => type === "month")?.value ?? "",
    year: parts.find(({ type }) => type === "year")?.value ?? "",
  };
}

export function periodLabel(period: ReportPeriod): string {
  if (period.kind === "yearly") return period.start.slice(0, 4);
  if (period.kind === "monthly") return monthLong.format(utcDate(period.start));
  const start = dateParts(period.start);
  const end = dateParts(period.end);
  if (start.month === end.month && start.year === end.year) {
    return `${start.day}–${end.day} ${end.month} ${end.year}`;
  }
  return `${start.day} ${start.month} ${start.year} – ${end.day} ${end.month} ${end.year}`;
}

export function bucketTickLabel(period: ReportPeriod, date: string): string {
  if (period.kind === "yearly") return monthShort.format(utcDate(date));
  return dayMonth.format(utcDate(date));
}

export function percentText(percent: number): string {
  return `${percentFormat.format(percent)}%`;
}

export function chartAxisRupiah(value: number): string {
  return `Rp${compactMillions.format(value / 1_000_000)} jt`;
}
