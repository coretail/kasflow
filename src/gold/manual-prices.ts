import type { LocalRepository } from "../data/repository";
import type { Entity } from "../data/schema";
import { StorageError } from "../data/storage-error";
import { assertCalendarDate } from "../domain/calendar";
import { normalizeGoldBrand } from "../domain/gold";
import { parseRupiah, positiveRupiah } from "../domain/money";
import { GoldInputError } from "./ledger";

export type GoldManualPrice = Entity<"goldManualPrices">;

export interface GoldManualPriceDraft {
  brand: string;
  publishedDate: string;
  buybackPerGram: string;
}

export interface GoldManualPriceInput {
  brand: string;
  publishedDate: string;
  buybackPerGram: number;
}

export function manualPriceInput(
  draft: GoldManualPriceDraft,
  today: string,
): GoldManualPriceInput {
  let brand: string;
  try {
    brand = normalizeGoldBrand(draft.brand);
  } catch {
    throw new GoldInputError("brand", "Isi nama merek.");
  }
  try {
    assertCalendarDate(draft.publishedDate);
  } catch {
    throw new GoldInputError(
      "publishedDate",
      "Isi tanggal berlaku yang valid.",
    );
  }
  if (draft.publishedDate > today) {
    throw new GoldInputError(
      "publishedDate",
      "Tanggal berlaku tidak boleh setelah hari ini.",
    );
  }
  let buybackPerGram: number;
  try {
    buybackPerGram = positiveRupiah(parseRupiah(draft.buybackPerGram));
  } catch {
    throw new GoldInputError(
      "buybackPerGram",
      "Buyback harus Rupiah positif dalam batas aman.",
    );
  }
  return { brand, publishedDate: draft.publishedDate, buybackPerGram };
}

export function createGoldManualPrice(
  repo: LocalRepository,
  operationId: string,
  draft: GoldManualPriceDraft,
  today: string,
) {
  return repo.commitWith(
    operationId,
    ["settings", "goldManualPrices"],
    async (read) => {
      const [settings, rows] = await Promise.all([
        read.list("settings"),
        read.list("goldManualPrices"),
      ]);
      if (!settings[0]) throw new StorageError("profile-required");
      const input = manualPriceInput(draft, today);
      if (rows.some((row) => row.brand === input.brand)) {
        throw new GoldInputError(
          "brand",
          "Harga manual merek ini sudah ada.",
          input.brand,
        );
      }
      return [
        {
          kind: "create",
          store: "goldManualPrices",
          value: { id: crypto.randomUUID(), ...input },
        },
      ];
    },
  );
}

export function updateGoldManualPrice(
  repo: LocalRepository,
  operationId: string,
  current: GoldManualPrice,
  draft: GoldManualPriceDraft,
  today: string,
) {
  return repo.commitWith(
    operationId,
    ["settings", "goldManualPrices"],
    async (read) => {
      const [settings, latest] = await Promise.all([
        read.list("settings"),
        read.get("goldManualPrices", current.id),
      ]);
      if (!settings[0]) throw new StorageError("profile-required");
      if (!latest || latest.revision !== current.revision) {
        throw new StorageError("stale");
      }
      const input = manualPriceInput(draft, today);
      if (input.brand !== latest.brand) {
        const rows = await read.list("goldManualPrices");
        if (
          rows.some((row) => row.brand === input.brand && row.id !== latest.id)
        ) {
          throw new GoldInputError(
            "brand",
            "Harga manual merek ini sudah ada.",
            input.brand,
          );
        }
      }
      return [
        {
          kind: "update",
          store: "goldManualPrices",
          expectedRevision: current.revision,
          value: { id: latest.id, ...input },
        },
      ];
    },
  );
}

export function deleteGoldManualPrice(
  repo: LocalRepository,
  operationId: string,
  current: GoldManualPrice,
) {
  return repo.commit(operationId, [
    {
      kind: "delete",
      store: "goldManualPrices",
      id: current.id,
      expectedRevision: current.revision,
    },
  ]);
}
