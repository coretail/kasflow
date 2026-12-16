import type { Entity } from "../data/schema";

export type GoldRow = Extract<
  Entity<"transactions">,
  { gold: { brand: string } }
>;

export function isGoldRow(row: Entity<"transactions">): row is GoldRow {
  return row.kind === "gold_buy" || row.kind === "gold_sell";
}
