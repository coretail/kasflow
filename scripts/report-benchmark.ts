import { performance } from "node:perf_hooks";
import { reportPeriod } from "../src/domain/calendar";
import {
  reportScaleProfile,
  reportScaleToday,
} from "../src/reports/fixtures/report-scale";
import { reportSummary } from "../src/reports/report";

const profile = reportScaleProfile();
const december = reportPeriod("monthly", reportScaleToday);
const warmups = 3;
const repetitions = 30;

for (let index = 0; index < warmups; index += 1) {
  reportSummary(profile, december, reportScaleToday);
}

const samples: number[] = [];
for (let index = 0; index < repetitions; index += 1) {
  const started = performance.now();
  const result = reportSummary(profile, december, reportScaleToday);
  samples.push(performance.now() - started);
  if (index === 0) {
    if (result.today.actualBalance !== 9_000_000) {
      throw new Error("Saldo sintetis tidak sesuai.");
    }
    if (result.today.activeObligations !== 0) {
      throw new Error("Kewajiban sintetis tidak sesuai.");
    }
    if (result.period.bills?.scheduled !== 1_000_000) {
      throw new Error("Tagihan sintetis tidak sesuai.");
    }
  }
}

const sorted = samples.toSorted((left, right) => left - right);
const pick = (quantile: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))];
const mean =
  samples.reduce((total, value) => total + value, 0) / samples.length;

console.log(
  JSON.stringify(
    {
      transactions: profile.transactions.length,
      liabilities: profile.liabilities.length,
      repetitions,
      minMs: Number(sorted[0]?.toFixed(2)),
      meanMs: Number(mean.toFixed(2)),
      medianMs: Number(pick(0.5)?.toFixed(2)),
      p95Ms: Number(pick(0.95)?.toFixed(2)),
      maxMs: Number(sorted.at(-1)?.toFixed(2)),
    },
    null,
    2,
  ),
);
