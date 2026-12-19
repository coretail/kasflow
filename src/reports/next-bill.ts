import type { Profile } from "../accounts/accounts";
import {
  liabilityLedger,
  summarizeLiabilityFromLedger,
} from "../liabilities/liabilities";
import { summarizeNextBill, type NextBill } from "../liabilities/due-dates";

/**
 * The Home next-bill selector: one liability ledger and the report `today`
 * cutoff, so future contracts and payments never affect today's bill.
 */
export function nextBillSummary(profile: Profile, today: string): NextBill {
  const ledger = liabilityLedger(
    profile.installments,
    profile.payments,
    profile.transactions,
  );
  const summaries = profile.liabilities
    .filter((liability) => liability.recordedDate <= today)
    .map((liability) =>
      summarizeLiabilityFromLedger(liability, ledger, { asOf: today }),
    );
  return summarizeNextBill(summaries, today);
}
