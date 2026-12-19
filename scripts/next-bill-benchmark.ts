import { performance } from "node:perf_hooks";
import { summarizeNextBill } from "../src/liabilities/due-dates";
import { summarizeLiability } from "../src/liabilities/liabilities";
import {
  reportScaleProfile,
  reportScaleToday,
} from "../src/reports/fixtures/report-scale";
import { nextBillSummary } from "../src/reports/next-bill";

const profile = reportScaleProfile();
const warmups = 3;
const repetitions = 30;

function measure(run: () => unknown) {
  for (let index = 0; index < warmups; index += 1) run();
  const samples: number[] = [];
  for (let index = 0; index < repetitions; index += 1) {
    const started = performance.now();
    run();
    samples.push(performance.now() - started);
  }
  const sorted = samples.toSorted((left, right) => left - right);
  const pick = (quantile: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))];
  return {
    medianMs: Number(pick(0.5)?.toFixed(2)),
    p95Ms: Number(pick(0.95)?.toFixed(2)),
    maxMs: Number(sorted.at(-1)?.toFixed(2)),
  };
}

const before = measure(() =>
  summarizeNextBill(
    profile.liabilities.map((liability) =>
      summarizeLiability(
        liability,
        profile.installments,
        profile.payments,
        profile.transactions,
      ),
    ),
    reportScaleToday,
  ),
);
const after = measure(() => nextBillSummary(profile, reportScaleToday));

console.log(
  JSON.stringify(
    {
      transactions: profile.transactions.length,
      liabilities: profile.liabilities.length,
      warmups,
      repetitions,
      before,
      after,
    },
    null,
    2,
  ),
);
