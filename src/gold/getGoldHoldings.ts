import type { Profile } from "../accounts/accounts";
import { goldBalances } from "./ledger";

export function getGoldHoldings(profile: Profile) {
  try {
    return goldBalances(profile.goldOpenings, profile.transactions);
  } catch {
    return null;
  }
}
