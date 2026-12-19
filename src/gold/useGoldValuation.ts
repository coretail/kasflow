import { useMemo } from "react";
import type { Profile } from "../accounts/accounts";
import { goldCostBasis } from "../domain/gold-valuation";
import { useJakartaToday } from "../useJakartaToday";
import { isGoldRow } from "./gold-row";
import { goldBalances } from "./ledger";
import { resolveGoldPriceReferences } from "./price-reference";
import { useGoldPrices } from "./gold-price-context";
import { goldValuation, type GoldValuation } from "./valuation";

export interface GoldValuationState {
  holdings: ReturnType<typeof goldBalances> | null | undefined;
  valuation: GoldValuation | null | undefined;
  priceState: ReturnType<typeof useGoldPrices>["state"];
  today: string;
}

export function useGoldValuation(
  profile: Profile | undefined,
): GoldValuationState {
  const { state: priceState } = useGoldPrices();
  const today = useJakartaToday();
  return useMemo(() => {
    if (!profile?.settings) {
      return { holdings: undefined, valuation: undefined, priceState, today };
    }
    let holdings: ReturnType<typeof goldBalances>;
    try {
      holdings = goldBalances(profile.goldOpenings, profile.transactions);
    } catch {
      return { holdings: null, valuation: null, priceState, today };
    }
    try {
      const points =
        priceState.status === "ready" ? priceState.snapshot.points : [];
      const references = resolveGoldPriceReferences(
        points,
        profile.goldManualPrices ?? [],
      );
      const valuation = goldValuation(
        goldCostBasis(
          profile.goldOpenings,
          profile.transactions.filter(isGoldRow),
        ),
        references,
        today,
      );
      return { holdings, valuation, priceState, today };
    } catch {
      return { holdings, valuation: null, priceState, today };
    }
  }, [profile, priceState, today]);
}
