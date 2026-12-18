import { createContext, useContext } from "react";
import type { GoldPriceCacheSnapshot } from "../data/gold-price-cache";
import type { StorageError } from "../data/storage-error";
import type { GoldPriceRefreshResult } from "./price-refresh";

export type GoldPriceCacheState =
  | { status: "loading" }
  | { status: "error"; error: StorageError }
  | { status: "ready"; snapshot: GoldPriceCacheSnapshot };

export type GoldPriceRefreshStatus =
  "idle" | "refreshing" | GoldPriceRefreshResult["status"];

export interface GoldPriceContextValue {
  state: GoldPriceCacheState;
  refreshStatus: GoldPriceRefreshStatus;
  refreshError: string | null;
  refresh: () => Promise<GoldPriceRefreshResult>;
}

export const GoldPriceContext = createContext<GoldPriceContextValue | null>(
  null,
);

export function useGoldPrices() {
  const value = useContext(GoldPriceContext);
  if (!value) throw new Error("GoldPriceProvider is required");
  return value;
}
