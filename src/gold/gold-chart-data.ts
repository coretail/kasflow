import { addCalendarDays } from "../domain/calendar";
import type { GoldPricePoint } from "../domain/gold-prices";
import { automaticGoldPriceHistory } from "./price-reference";

export const GOLD_CHART_DAYS = 30;

export interface GoldChartDatum {
  date: string;
  sellPerGram: number | null;
  buybackPerGram: number | null;
}

export interface GoldChartSeries {
  data: GoldChartDatum[];
  pointCount: number;
  start: string;
  end: string;
}

export function goldChartData(
  automaticPoints: readonly GoldPricePoint[],
  brand: string,
  today: string,
): GoldChartSeries {
  const start = addCalendarDays(today, -(GOLD_CHART_DAYS - 1));
  const byDate = new Map(
    automaticGoldPriceHistory(automaticPoints, brand).map((point) => [
      point.publishedDate,
      point,
    ]),
  );
  const data: GoldChartDatum[] = [];
  let pointCount = 0;
  for (let index = 0; index < GOLD_CHART_DAYS; index++) {
    const date = addCalendarDays(start, index);
    const point = byDate.get(date);
    if (point) pointCount++;
    data.push({
      date,
      sellPerGram: point?.sellPerGram ?? null,
      buybackPerGram: point?.buybackPerGram ?? null,
    });
  }
  return { data, pointCount, start, end: today };
}
