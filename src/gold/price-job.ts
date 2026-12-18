import { todayInJakarta } from "../domain/calendar";
import { GOLD_PRICE_BRANDS, type GoldPriceBrand } from "../domain/gold-prices";
import {
  latestGoldPriceDate,
  mergeGoldPriceObservations,
} from "./price-publication";
import type {
  GoldPriceQuota,
  GoldPriceSourceAdapter,
  GoldPriceSourceFailure,
} from "./price-source";
import type { GoldPriceStore } from "./price-store";

export type GoldPriceJobSlot = "10:00" | "13:00" | "16:00";
export type GoldPriceJobMode = "initial" | "retry";
export type GoldPriceBrandStatus = "updated" | "current" | "stale" | "failed";

export interface GoldPriceBrandReport {
  status: GoldPriceBrandStatus;
  publishedDate: string | null;
  reason: string | null;
}

export type GoldPriceJobStatus = "completed" | "partial" | "failed" | "skipped";

export type GoldPriceJobFailureKind = "provider" | "storage";

export interface GoldPriceJobReport {
  status: GoldPriceJobStatus;
  failureKind: GoldPriceJobFailureKind | null;
  reason: string | null;
  slot: GoldPriceJobSlot | null;
  mode: GoldPriceJobMode | null;
  today: string;
  startedAt: string;
  finishedAt: string;
  requestedBrands: GoldPriceBrand[];
  brands: Partial<Record<GoldPriceBrand, GoldPriceBrandReport>>;
  failures: GoldPriceSourceFailure[];
  quota: GoldPriceQuota | null;
  published: boolean;
}

export interface GoldPriceJobOptions {
  adapter: GoldPriceSourceAdapter;
  store: GoldPriceStore;
  clock?: () => Date;
  onReport?: (report: GoldPriceJobReport) => void | Promise<void>;
}

export interface GoldPriceJob {
  run(now: Date): Promise<GoldPriceJobReport>;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Maps a controlled clock instant to the active Jakarta schedule window.
 * The 10:00 slot runs all brands; 13:00 and 16:00 are selective retries.
 */
export function goldPriceSlotFor(now: Date): GoldPriceJobSlot | null {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError("Waktu proses tidak valid.");
  }
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  const minutes = wib.getUTCHours() * 60 + wib.getUTCMinutes();
  if (minutes < 10 * 60) return null;
  if (minutes < 13 * 60) return "10:00";
  if (minutes < 16 * 60) return "13:00";
  return "16:00";
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Kesalahan sumber tidak diketahui.";
}

export function createGoldPriceJob({
  adapter,
  store,
  clock = () => new Date(),
  onReport,
}: GoldPriceJobOptions): GoldPriceJob {
  async function emit(report: GoldPriceJobReport): Promise<GoldPriceJobReport> {
    await onReport?.(report);
    return report;
  }

  return {
    async run(now) {
      const startedAt = now.toISOString();
      const nowFinished = () => clock().toISOString();
      const today = todayInJakarta(now);
      const slot = goldPriceSlotFor(now);
      if (!slot) {
        return emit({
          status: "skipped",
          failureKind: null,
          reason: "outside-schedule",
          slot: null,
          mode: null,
          today,
          startedAt,
          finishedAt: nowFinished(),
          requestedBrands: [],
          brands: {},
          failures: [],
          quota: null,
          published: false,
        });
      }
      const mode: GoldPriceJobMode = slot === "10:00" ? "initial" : "retry";

      const locked = await store.withLock(
        async (): Promise<GoldPriceJobReport> => {
          let existing;
          try {
            existing = await store.read(today, now);
          } catch (error) {
            return emit({
              status: "failed",
              failureKind: "storage",
              reason: `Gagal membaca berkas harga tersimpan: ${errorMessage(error)}`,
              slot,
              mode,
              today,
              startedAt,
              finishedAt: nowFinished(),
              requestedBrands: [],
              brands: {},
              failures: [],
              quota: null,
              published: false,
            });
          }

          const requestedBrands =
            mode === "initial"
              ? [...GOLD_PRICE_BRANDS]
              : GOLD_PRICE_BRANDS.filter(
                  (brand) => latestGoldPriceDate(existing, brand) !== today,
                );
          const brands: Partial<Record<GoldPriceBrand, GoldPriceBrandReport>> =
            {};
          for (const brand of GOLD_PRICE_BRANDS) {
            if (requestedBrands.includes(brand)) continue;
            brands[brand] = {
              status: "current",
              publishedDate: latestGoldPriceDate(existing, brand),
              reason: null,
            };
          }

          if (requestedBrands.length === 0) {
            return emit({
              status: "skipped",
              failureKind: null,
              reason: "up-to-date",
              slot,
              mode,
              today,
              startedAt,
              finishedAt: nowFinished(),
              requestedBrands,
              brands,
              failures: [],
              quota: null,
              published: false,
            });
          }

          let points: readonly unknown[] = [];
          let sourceFailures: readonly GoldPriceSourceFailure[];
          let quota: GoldPriceQuota | null = null;
          try {
            const result = await adapter.fetchPrices({
              brands: requestedBrands,
              now,
            });
            if (!result || !Array.isArray(result.points)) {
              throw new RangeError("Respons sumber rusak.");
            }
            points = result.points;
            sourceFailures = Array.isArray(result.failures)
              ? result.failures
              : [];
            quota = result.quota ?? null;
          } catch (error) {
            sourceFailures = requestedBrands.map((brand) => ({
              brand,
              reason: errorMessage(error),
            }));
          }

          let merge;
          try {
            merge = mergeGoldPriceObservations({
              existing,
              observations: points,
              requestedBrands,
              today,
              now,
              generatedAt: startedAt,
              fetchedAt: startedAt,
            });
          } catch (error) {
            return emit({
              status: "failed",
              failureKind: "storage",
              reason: `Gagal menggabungkan harga: ${errorMessage(error)}`,
              slot,
              mode,
              today,
              startedAt,
              finishedAt: nowFinished(),
              requestedBrands,
              brands,
              failures: [],
              quota,
              published: false,
            });
          }

          const sourceFailureByBrand = new Map<GoldPriceBrand, string>();
          for (const failure of sourceFailures) {
            if (failure && failure.brand) {
              sourceFailureByBrand.set(failure.brand, failure.reason);
            }
          }

          for (const brand of requestedBrands) {
            const outcome = merge.outcomes[brand];
            const latest = latestGoldPriceDate(merge.file, brand);
            if (outcome?.status === "updated") {
              brands[brand] = {
                status: "updated",
                publishedDate: outcome.point.publishedDate,
                reason: null,
              };
            } else if (outcome?.status === "corrected") {
              brands[brand] = {
                status: "updated",
                publishedDate: outcome.point.publishedDate,
                reason: null,
              };
            } else if (outcome?.status === "stale") {
              brands[brand] = {
                status: "stale",
                publishedDate: latest,
                reason:
                  "Tanggal publikasi sumber lebih lama dari data tersimpan.",
              };
            } else if (outcome?.status === "invalid") {
              brands[brand] = {
                status: "failed",
                publishedDate: latest,
                reason: outcome.reason,
              };
            } else {
              brands[brand] = {
                status: "failed",
                publishedDate: latest,
                reason:
                  sourceFailureByBrand.get(brand) ??
                  "Sumber tidak mengembalikan data untuk merek ini.",
              };
            }
          }

          const failures = requestedBrands.flatMap((brand) => {
            const brandReport = brands[brand];
            return brandReport?.status === "failed"
              ? [{ brand, reason: brandReport.reason ?? "Gagal" }]
              : [];
          });

          const successCount = requestedBrands.filter(
            (brand) => brands[brand]?.status === "updated",
          ).length;
          const failureKindOfBrands: GoldPriceJobFailureKind | null =
            successCount < requestedBrands.length ? "provider" : null;
          let published = false;
          let status: GoldPriceJobStatus;
          let failureKind: GoldPriceJobFailureKind | null;
          let reason: string | null = null;

          if (successCount === 0) {
            status = "failed";
            failureKind = "provider";
            reason =
              failures.length === requestedBrands.length
                ? "Semua merek gagal diperbarui."
                : "Tidak ada merek yang menghasilkan acuan lebih baru.";
          } else {
            try {
              await store.publish(merge.file, { today, now });
              published = true;
              status =
                successCount === requestedBrands.length
                  ? "completed"
                  : "partial";
              failureKind = failureKindOfBrands;
            } catch (error) {
              status = "failed";
              failureKind = "storage";
              reason = `Gagal menerbitkan berkas harga: ${errorMessage(error)}`;
            }
          }

          return emit({
            status,
            failureKind,
            reason,
            slot,
            mode,
            today,
            startedAt,
            finishedAt: nowFinished(),
            requestedBrands,
            brands,
            failures,
            quota,
            published,
          });
        },
      );

      if (!locked.acquired) {
        return emit({
          status: "skipped",
          failureKind: null,
          reason: "locked",
          slot,
          mode,
          today,
          startedAt,
          finishedAt: nowFinished(),
          requestedBrands: [],
          brands: {},
          failures: [],
          quota: null,
          published: false,
        });
      }
      return locked.value;
    },
  };
}
