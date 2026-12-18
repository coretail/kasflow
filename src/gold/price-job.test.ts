// @vitest-environment node
import * as nodeFs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { completeGoldPrices } from "../domain/fixtures/gold-prices";
import type { GoldPriceBrand } from "../domain/gold-prices";
import {
  createGoldPriceJob,
  goldPriceSlotFor,
  type GoldPriceJobReport,
} from "./price-job";
import {
  createFileGoldPriceStore,
  type GoldPriceFileSystem,
  type GoldPriceStore,
} from "./price-store";
import {
  createFixtureGoldPriceAdapter,
  type GoldPriceSourceAdapter,
} from "./price-source";

const directories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await nodeFs.mkdtemp(join(tmpdir(), "kasflow-gold-price-"));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) =>
        nodeFs.rm(directory, { recursive: true, force: true }),
      ),
  );
});

function point(
  brand: GoldPriceBrand,
  publishedDate: string,
  sellPerGram: number,
  buybackPerGram: number,
) {
  return {
    brand,
    source: "fixture",
    publishedDate,
    sellPerGram,
    buybackPerGram,
  };
}

const at10 = new Date("2026-12-18T03:00:00.000Z");
const at13 = new Date("2026-12-18T06:00:00.000Z");
const at16 = new Date("2026-12-18T09:00:00.000Z");

function completePoints(publishedDate: string) {
  return [
    point("ANTAM", publishedDate, 2_500_000, 2_200_000),
    point("UBS", publishedDate, 2_450_000, 2_150_000),
    point("Galeri 24", publishedDate, 2_400_000, 2_100_000),
  ];
}

async function activeGenerationLock(directory: string) {
  const names = await nodeFs.readdir(directory);
  const entries = names
    .map((name) => {
      const match = /^gold-prices\.json\.lock\.gen\.(\d+)$/.exec(name);
      return match ? { name, generation: Number(match[1]) } : null;
    })
    .filter((entry): entry is { name: string; generation: number } =>
      Boolean(entry),
    )
    .sort((a, b) => b.generation - a.generation);
  const current = entries[0];
  if (!current) throw new Error("Generation lock tidak ditemukan");
  const path = join(directory, current.name);
  const raw = await nodeFs.readFile(path, "utf8");
  return {
    path,
    raw,
    metadata: JSON.parse(raw) as {
      owner: string;
      released?: boolean;
      expiresAt: string;
    },
  };
}

describe("daily gold price job schedule", () => {
  it("maps controlled Jakarta clock times to the initial and retry slots", () => {
    expect(goldPriceSlotFor(new Date("2026-12-18T02:59:59.000Z"))).toBeNull();
    expect(goldPriceSlotFor(at10)).toBe("10:00");
    expect(goldPriceSlotFor(at13)).toBe("13:00");
    expect(goldPriceSlotFor(at16)).toBe("16:00");
  });

  it("skips outside the schedule without calling the source", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({ directory });
    let calls = 0;
    const adapter = createFixtureGoldPriceAdapter(() => {
      calls++;
      return { points: [] };
    });
    const job = createGoldPriceJob({ adapter, store });

    const report = await job.run(new Date("2026-12-18T02:00:00.000Z"));

    expect(report).toMatchObject({
      status: "skipped",
      reason: "outside-schedule",
      slot: null,
      mode: null,
      published: false,
    });
    expect(calls).toBe(0);
    expect(await store.read("2026-12-18")).toBeNull();
  });
});

describe("daily gold price job publication", () => {
  it("handles AC21 late, duplicate, corrupt, partial retry and source dates", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({ directory });
    const calls: Array<{ brands: GoldPriceBrand[]; at: string }> = [];
    const reports: GoldPriceJobReport[] = [];
    const adapter = createFixtureGoldPriceAdapter(({ brands, now }) => {
      calls.push({ brands: [...brands], at: now.toISOString() });
      const callNumber = calls.length;
      if (callNumber === 1) {
        return {
          points: [
            point("ANTAM", "2026-12-18", 2_500_000, 2_200_000),
            point("ANTAM", "2026-12-18", 2_500_000, 2_200_000),
            { ...point("Galeri 24", "2026-12-18", 0, 2_100_000) },
          ],
          failures: [{ brand: "UBS", reason: "Sumber terlambat" }],
          quota: { limit: 30, remaining: 29, used: 1 },
        };
      }
      if (callNumber === 2) {
        return {
          points: [
            point("UBS", "2026-12-18", 2_450_000, 2_150_000),
            point("Galeri 24", "2026-12-17", 2_390_000, 2_090_000),
          ],
          quota: { limit: 30, remaining: 28, used: 2 },
        };
      }
      return {
        points: [point("Galeri 24", "2026-12-18", 2_400_000, 2_100_000)],
        quota: { limit: 30, remaining: 27, used: 3 },
      };
    });
    const job = createGoldPriceJob({
      adapter,
      store,
      onReport: (report) => {
        reports.push(report);
      },
    });

    const initial = await job.run(at10);
    expect(initial).toMatchObject({
      status: "partial",
      failureKind: "provider",
      published: true,
      slot: "10:00",
      mode: "initial",
      requestedBrands: ["ANTAM", "UBS", "Galeri 24"],
      quota: { limit: 30, remaining: 29, used: 1 },
    });
    expect(initial.brands.ANTAM).toEqual({
      status: "updated",
      publishedDate: "2026-12-18",
      reason: null,
    });
    expect(initial.brands.UBS).toMatchObject({
      status: "failed",
      reason: "Provider terlambat merespons.",
    });
    expect(initial.brands["Galeri 24"]?.status).toBe("failed");
    expect(initial.failures).toHaveLength(2);
    const afterInitial = await store.read("2026-12-18");
    expect(afterInitial?.prices).toHaveLength(1);
    expect(afterInitial?.prices[0]).toMatchObject({
      brand: "ANTAM",
      publishedDate: "2026-12-18",
      fetchedAt: at10.toISOString(),
    });

    const retry13 = await job.run(at13);
    expect(retry13.status).toBe("completed");
    expect(retry13.requestedBrands).toEqual(["UBS", "Galeri 24"]);
    expect(retry13.brands.ANTAM).toEqual({
      status: "current",
      publishedDate: "2026-12-18",
      reason: null,
    });
    expect(retry13.brands.UBS).toMatchObject({
      status: "updated",
      publishedDate: "2026-12-18",
    });
    expect(retry13.brands["Galeri 24"]).toMatchObject({
      status: "updated",
      publishedDate: "2026-12-17",
    });

    const retry16 = await job.run(at16);
    expect(retry16.status).toBe("completed");
    expect(retry16.requestedBrands).toEqual(["Galeri 24"]);
    expect(retry16.brands.ANTAM?.status).toBe("current");
    expect(retry16.brands.UBS?.status).toBe("current");
    expect(retry16.brands["Galeri 24"]).toMatchObject({
      status: "updated",
      publishedDate: "2026-12-18",
    });

    expect(calls.map((call) => call.brands)).toEqual([
      ["ANTAM", "UBS", "Galeri 24"],
      ["UBS", "Galeri 24"],
      ["Galeri 24"],
    ]);
    expect(reports).toHaveLength(3);
    const finalFile = await store.read("2026-12-18");
    expect(
      finalFile?.prices.map((price) => [price.brand, price.publishedDate]),
    ).toEqual([
      ["ANTAM", "2026-12-18"],
      ["UBS", "2026-12-18"],
      ["Galeri 24", "2026-12-17"],
      ["Galeri 24", "2026-12-18"],
    ]);
    expect(await nodeFs.readdir(directory)).not.toContain(
      "gold-prices.json.lock",
    );
  });

  it("prevents overlapping duplicate jobs and keeps each brand/date unique", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({ directory });
    let calls = 0;
    let markStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const adapter: GoldPriceSourceAdapter = createFixtureGoldPriceAdapter(
      async ({ brands }) => {
        calls++;
        if (calls === 1) {
          markStarted();
          await gate;
        }
        return {
          points: brands.map((brand, index) =>
            point(
              brand,
              "2026-12-18",
              2_500_000 + index * 1_000,
              2_200_000 + index * 1_000,
            ),
          ),
        };
      },
    );
    const job = createGoldPriceJob({ adapter, store });

    const firstPromise = job.run(at10);
    await started;
    const duplicate = await job.run(at10);
    expect(duplicate).toMatchObject({
      status: "skipped",
      reason: "locked",
      published: false,
    });
    expect(calls).toBe(1);
    expect(await store.read("2026-12-18")).toBeNull();

    release();
    const first = await firstPromise;
    expect(first.status).toBe("completed");
    expect(first.published).toBe(true);

    const second = await job.run(at10);
    expect(second.status).toBe("completed");
    expect(calls).toBe(2);
    const file = await store.read("2026-12-18");
    expect(file?.prices).toHaveLength(3);
    expect(
      new Set(
        file?.prices.map((price) => `${price.brand}|${price.publishedDate}`),
      ).size,
    ).toBe(3);

    const retryWithNothingLeft = await job.run(at13);
    expect(retryWithNothingLeft).toMatchObject({
      status: "skipped",
      reason: "up-to-date",
      published: false,
      requestedBrands: [],
    });
    expect(calls).toBe(2);
  });

  it("preserves the last valid file on write failure and restores corrupt primary from backup", async () => {
    const directory = await temporaryDirectory();
    const baselineStore = createFileGoldPriceStore({ directory });
    const baselineJob = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => ({
        points: completePoints("2026-12-18"),
      })),
      store: baselineStore,
    });
    await baselineJob.run(at10);
    const baseline = await baselineStore.read("2026-12-18");
    expect(baseline?.prices).toHaveLength(3);

    const primaryPath = join(directory, "gold-prices.json");
    let failPrimaryRename = true;
    const failingFs: GoldPriceFileSystem = {
      mkdir: nodeFs.mkdir,
      readFile: nodeFs.readFile,
      readdir: nodeFs.readdir,
      writeFile: nodeFs.writeFile,
      unlink: nodeFs.unlink,
      open: nodeFs.open,
      stat: nodeFs.stat,
      rename: async (
        from: Parameters<typeof nodeFs.rename>[0],
        to: Parameters<typeof nodeFs.rename>[1],
      ) => {
        if (failPrimaryRename && String(to) === primaryPath) {
          failPrimaryRename = false;
          throw Object.assign(new Error("Ruang disk penuh"), {
            code: "ENOSPC",
          });
        }
        return nodeFs.rename(from, to);
      },
    };
    const failingStore = createFileGoldPriceStore({
      directory,
      fs: failingFs,
    });
    const nextDay = new Date("2026-12-19T03:00:00.000Z");
    const nextDayAdapter = createFixtureGoldPriceAdapter(() => ({
      points: completePoints("2026-12-19"),
    }));
    const failingJob = createGoldPriceJob({
      adapter: nextDayAdapter,
      store: failingStore,
    });

    const failed = await failingJob.run(nextDay);
    expect(failed).toMatchObject({
      status: "failed",
      failureKind: "storage",
      published: false,
    });
    expect(failed.reason).toContain("Gagal menerbitkan");
    expect(
      await baselineStore.read(
        "2026-12-19",
        new Date("2026-12-19T05:00:00.000Z"),
      ),
    ).toEqual(baseline);
    expect(
      (await nodeFs.readdir(directory)).filter(
        (name) => name.endsWith(".tmp") || name.endsWith(".lock"),
      ),
    ).toEqual([]);

    const retryJob = createGoldPriceJob({
      adapter: nextDayAdapter,
      store: baselineStore,
    });
    const retried = await retryJob.run(nextDay);
    expect(retried).toMatchObject({ status: "completed", published: true });
    const afterRetry = await baselineStore.read(
      "2026-12-19",
      new Date("2026-12-19T05:00:00.000Z"),
    );
    expect(afterRetry?.prices).toHaveLength(6);

    await nodeFs.writeFile(primaryPath, "bukan json", "utf8");
    const restoredReport = await retryJob.run(
      new Date("2026-12-19T06:00:00.000Z"),
    );
    expect(restoredReport).toMatchObject({
      status: "skipped",
      reason: "up-to-date",
    });
    const restoredRaw = await nodeFs.readFile(primaryPath, "utf8");
    expect(JSON.parse(restoredRaw)).toEqual(afterRetry);
  });
});

describe("gold price job status reporting", () => {
  it("reports completed and uses the actual injectable finish time", async () => {
    const directory = await temporaryDirectory();
    let current = new Date(at10);
    const store = createFileGoldPriceStore({
      directory,
      clock: () => current,
    });
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => {
        current = new Date("2026-12-18T03:00:05.000Z");
        return { points: completePoints("2026-12-18") };
      }),
      store,
      clock: () => current,
    });

    const report = await job.run(at10);

    expect(report).toMatchObject({
      status: "completed",
      failureKind: null,
      reason: null,
      published: true,
      startedAt: at10.toISOString(),
      finishedAt: "2026-12-18T03:00:05.000Z",
    });
    expect(await store.read("2026-12-18")).not.toBeNull();
  });

  it("reports partial success for some updated brands and keeps failure details", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({ directory });
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => ({
        points: [point("ANTAM", "2026-12-18", 2_500_000, 2_200_000)],
        failures: [{ brand: "UBS", reason: "Kuota habis" }],
        quota: { limit: 30, remaining: 0, used: 30 },
      })),
      store,
    });

    const report = await job.run(at10);

    expect(report).toMatchObject({
      status: "partial",
      failureKind: "provider",
      published: true,
      requestedBrands: ["ANTAM", "UBS", "Galeri 24"],
      quota: { limit: 30, remaining: 0, used: 30 },
    });
    expect(report.failures).toEqual([
      { brand: "UBS", reason: "Kuota provider habis atau terlampaui." },
      {
        brand: "Galeri 24",
        reason: "Sumber tidak mengembalikan data untuk merek ini.",
      },
    ]);
    expect(report.brands.ANTAM).toMatchObject({
      status: "updated",
      publishedDate: "2026-12-18",
    });
    expect((await store.read("2026-12-18"))?.prices).toHaveLength(1);
  });

  it("reports total failure without publishing an empty file when the adapter throws", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({ directory });
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => {
        throw new Error("Provider tidak dapat dihubungi");
      }),
      store,
    });

    const report = await job.run(at10);

    expect(report).toMatchObject({
      status: "failed",
      failureKind: "provider",
      published: false,
      reason: "Semua merek gagal diperbarui.",
    });
    expect(report.failures).toEqual(
      ["ANTAM", "UBS", "Galeri 24"].map((brand) => ({
        brand,
        reason: "Provider tidak dapat dihubungi.",
      })),
    );
    await expect(
      nodeFs.access(join(directory, "gold-prices.json")),
    ).rejects.toThrow();
  });

  it.each([
    ["empty points", []],
    ["corrupt response", "bukan-array"],
  ])(
    "reports total failure for %s without overwriting prior valid data",
    async (_, points) => {
      const directory = await temporaryDirectory();
      const baselineStore = createFileGoldPriceStore({ directory });
      await createGoldPriceJob({
        adapter: createFixtureGoldPriceAdapter(() => ({
          points: completePoints("2026-12-18"),
        })),
        store: baselineStore,
      }).run(at10);
      const baseline = await baselineStore.read("2026-12-18");
      const nextDay = new Date("2026-12-19T03:00:00.000Z");
      const job = createGoldPriceJob({
        adapter: createFixtureGoldPriceAdapter(() => ({
          points: points as unknown as readonly unknown[],
        })),
        store: baselineStore,
      });

      const report = await job.run(nextDay);

      expect(report).toMatchObject({
        status: "failed",
        failureKind: "provider",
        published: false,
      });
      expect(
        await baselineStore.read(nextDay.toISOString().slice(0, 10), nextDay),
      ).toEqual(baseline);
    },
  );
});

describe("gold price job report sanitization", () => {
  const secret = "sk_live_SYNTHETIC_SECRET_123";
  const sensitiveTokens = [
    secret,
    "Authorization",
    "Bearer",
    "X-API-Key",
    "api_key",
    "https://api.example.test",
    "stack trace",
    "atur Rahasia",
  ];
  function expectSafe(serialized: string) {
    for (const token of sensitiveTokens) {
      expect(serialized).not.toContain(token);
    }
  }

  it("sanitizes per-brand failures, quota extras, and onReport output", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({ directory });
    const reports: unknown[] = [];
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => ({
        points: [point("ANTAM", "2026-12-18", 2_500_000, 2_200_000)],
        failures: [
          {
            brand: "UBS",
            reason: `Authorization: Bearer ${secret} timeout`,
          },
          {
            brand: "Galeri 24",
            reason: `X-API-Key: ${secret} stack trace at adapter.js`,
          },
        ],
        quota: {
          limit: 30,
          remaining: 1,
          used: 2,
          apiKey: secret,
          authorization: `Bearer ${secret}`,
        } as unknown as { limit: number; remaining: number; used: number },
      })),
      store,
      onReport: (report) => {
        reports.push(JSON.parse(JSON.stringify(report)));
      },
    });

    const report = await job.run(at10);

    expect(report).toMatchObject({
      status: "partial",
      failureKind: "provider",
      published: true,
      quota: { limit: 30, remaining: 1, used: 2 },
    });
    expect(report.failures).toEqual([
      { brand: "UBS", reason: "Provider terlambat merespons." },
      { brand: "Galeri 24", reason: "Provider melaporkan kegagalan." },
    ]);
    expect(reports).toHaveLength(1);
    expectSafe(JSON.stringify({ report, reports }));
  });

  it("sanitizes exceptions thrown by the adapter", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({ directory });
    const reports: unknown[] = [];
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => {
        throw new Error(
          `Authorization: Bearer ${secret} https://api.example.test/prices?api_key=${secret}\n stack trace at adapter.js`,
        );
      }),
      store,
      onReport: (report) => {
        reports.push(JSON.parse(JSON.stringify(report)));
      },
    });

    const report = await job.run(at10);

    expect(report).toMatchObject({
      status: "failed",
      failureKind: "provider",
      published: false,
    });
    expect(report.failures).toHaveLength(3);
    for (const failure of report.failures) {
      expect(failure.reason).toBe("Provider gagal mengambil harga.");
    }
    expectSafe(JSON.stringify({ report, reports }));
  });

  it.each([
    [
      "read",
      {
        withLock: async (work: () => Promise<unknown>) => ({
          acquired: true as const,
          value: await work(),
        }),
        read: async (): Promise<never> => {
          throw new Error(`Authorization: Bearer ${secret} storage`);
        },
        publish: async () => {},
      },
      "Gagal membaca berkas harga tersimpan.",
    ],
    [
      "lock",
      {
        withLock: async () => {
          throw new Error(`X-API-Key: ${secret} lock`);
        },
        read: async (): Promise<null> => null,
        publish: async (): Promise<void> => {},
      },
      "Gagal mengunci publikasi harga.",
    ],
    [
      "publish",
      {
        withLock: async (work: () => Promise<unknown>) => ({
          acquired: true as const,
          value: await work(),
        }),
        read: async (): Promise<null> => null,
        publish: async (): Promise<void> => {
          throw new Error(`https://api.example.test?api_key=${secret}`);
        },
      },
      "Gagal menerbitkan berkas harga.",
    ],
  ] as const)(
    "sanitizes %s storage errors",
    async (_, store, expectedReason) => {
      const reports: unknown[] = [];
      const job = createGoldPriceJob({
        adapter: createFixtureGoldPriceAdapter(() => ({
          points: completePoints("2026-12-18"),
        })),
        store: store as unknown as GoldPriceStore,
        onReport: (report) => {
          reports.push(JSON.parse(JSON.stringify(report)));
        },
      });

      const report = await job.run(at10);

      expect(report).toMatchObject({
        status: "failed",
        failureKind: "storage",
        reason: expectedReason,
        published: false,
      });
      expectSafe(JSON.stringify({ report, reports }));
    },
  );
});

describe("gold price publication lock recovery", () => {
  it("recovers a stale lock left by a crash and allows later jobs", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({
      directory,
      clock: () => new Date("2026-12-18T03:00:00.000Z"),
    });
    const lockPath = join(directory, "gold-prices.json.lock");
    await nodeFs.writeFile(
      lockPath,
      JSON.stringify({
        owner: "crashed-job",
        pid: 999_999,
        acquiredAt: "2026-12-18T01:00:00.000Z",
        expiresAt: "2026-12-18T01:30:00.000Z",
      }),
      "utf8",
    );
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => ({
        points: completePoints("2026-12-18"),
      })),
      store,
    });

    const report = await job.run(at10);
    expect(report).toMatchObject({ status: "completed", published: true });
    expect(await store.read("2026-12-18")).not.toBeNull();
    await expect(nodeFs.access(lockPath)).rejects.toThrow();

    const next = await job.run(at13);
    expect(next).toMatchObject({
      status: "skipped",
      reason: "up-to-date",
      published: false,
    });
  });

  it("lets only one of two concurrent recoveries acquire a stale lock", async () => {
    const directory = await temporaryDirectory();
    const now = () => new Date("2026-12-18T03:00:00.000Z");
    const storeA = createFileGoldPriceStore({
      directory,
      clock: now,
      lockLeaseMs: 1_000,
    });
    const storeB = createFileGoldPriceStore({
      directory,
      clock: now,
      lockLeaseMs: 1_000,
    });
    await nodeFs.writeFile(
      join(directory, "gold-prices.json.lock"),
      JSON.stringify({
        owner: "crashed-job",
        pid: 999_999,
        acquiredAt: "2026-12-18T02:00:00.000Z",
        expiresAt: "2026-12-18T02:30:00.000Z",
      }),
      "utf8",
    );
    let works = 0;
    const work = async (name: string) => {
      works++;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return name;
    };

    const [a, b] = await Promise.all([
      storeA.withLock(() => work("a")),
      storeB.withLock(() => work("b")),
    ]);

    const acquired = [a, b].filter((result) => result.acquired);
    expect(acquired).toHaveLength(1);
    expect(works).toBe(1);
    expect(acquired[0]).toMatchObject({ acquired: true });
    const names = [a, b]
      .filter((result) => result.acquired)
      .map((result) => (result.acquired ? result.value : ""));
    expect(names).toEqual(["a"].includes(names[0] ?? "") ? names : ["b"]);
    await expect(
      nodeFs.access(join(directory, "gold-prices.json.lock")),
    ).rejects.toThrow();
    await expect(
      nodeFs.access(join(directory, "gold-prices.json.lock.recover")),
    ).rejects.toThrow();
  });

  it("prevents an old owner from publishing or deleting a newer owner's lock", async () => {
    const directory = await temporaryDirectory();
    const state = { now: new Date("2026-12-18T03:00:00.000Z") };
    const options = {
      directory,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    };
    const oldStore = createFileGoldPriceStore(options);
    const newStore = createFileGoldPriceStore(options);
    const lockPath = join(directory, "gold-prices.json.lock");
    let markOldStarted: () => void = () => {};
    const oldStarted = new Promise<void>((resolve) => {
      markOldStarted = resolve;
    });
    let releaseOld: () => void = () => {};
    const oldGate = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    const oldPromise = oldStore
      .withLock(async () => {
        markOldStarted();
        await oldGate;
        await oldStore.publish(completeGoldPrices, {
          today: "2026-12-18",
          now: state.now,
        });
        return "old";
      })
      .catch((error: unknown) => error);
    await oldStarted;
    const oldLock = await activeGenerationLock(directory);

    state.now = new Date("2026-12-18T03:00:05.000Z");
    const newFile = structuredClone(completeGoldPrices);
    newFile.generatedAt = "2026-12-18T03:00:05.000Z";
    for (const price of newFile.prices) {
      price.fetchedAt = "2026-12-18T03:00:05.000Z";
    }
    newFile.prices[0]!.sellPerGram = 2_600_000;
    let markNewStarted: () => void = () => {};
    const newStarted = new Promise<void>((resolve) => {
      markNewStarted = resolve;
    });
    let releaseNew: () => void = () => {};
    const newGate = new Promise<void>((resolve) => {
      releaseNew = resolve;
    });
    const newPromise = newStore.withLock(async () => {
      markNewStarted();
      await newGate;
      await newStore.publish(newFile, {
        today: "2026-12-18",
        now: state.now,
      });
      return "new";
    });
    await newStarted;
    const newLock = await activeGenerationLock(directory);
    expect(newLock.metadata.owner).not.toBe(oldLock.metadata.owner);

    releaseOld();
    const oldError = await oldPromise;
    expect(oldError).toBeInstanceOf(Error);
    expect((oldError as Error).message).toContain("Kepemilikan lock");
    expect(await nodeFs.readFile(newLock.path, "utf8")).toBe(newLock.raw);

    releaseNew();
    await expect(newPromise).resolves.toEqual({
      acquired: true,
      value: "new",
    });
    await expect(nodeFs.access(lockPath)).rejects.toThrow();
    const releasedLock = await activeGenerationLock(directory);
    expect(releasedLock.path).toBe(newLock.path);
    expect(releasedLock.metadata).toMatchObject({
      owner: newLock.metadata.owner,
      released: true,
    });
    const published = JSON.parse(
      await nodeFs.readFile(join(directory, "gold-prices.json"), "utf8"),
    );
    expect(published).toEqual(newFile);
  });

  it("invalidates an old owner paused before rename so newer publication and backup stay intact", async () => {
    const directory = await temporaryDirectory();
    const state = { now: new Date("2026-12-18T03:00:00.000Z") };
    const options = {
      directory,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    };
    const primaryPath = join(directory, "gold-prices.json");
    const backupPath = join(directory, "gold-prices.json.last-valid");
    let markRenameStarted: () => void = () => {};
    const renameStarted = new Promise<void>((resolve) => {
      markRenameStarted = resolve;
    });
    let releaseRename: () => void = () => {};
    const renameGate = new Promise<void>((resolve) => {
      releaseRename = resolve;
    });
    let paused = false;
    const oldFs: GoldPriceFileSystem = {
      mkdir: nodeFs.mkdir,
      readFile: nodeFs.readFile,
      readdir: nodeFs.readdir,
      writeFile: nodeFs.writeFile,
      unlink: nodeFs.unlink,
      open: nodeFs.open,
      stat: nodeFs.stat,
      rename: async (from, to) => {
        if (!paused && String(to) === primaryPath) {
          paused = true;
          markRenameStarted();
          await renameGate;
        }
        return nodeFs.rename(from, to);
      },
    };
    const oldStore = createFileGoldPriceStore({ ...options, fs: oldFs });
    const newStore = createFileGoldPriceStore(options);
    const oldFile = structuredClone(completeGoldPrices);
    oldFile.generatedAt = "2026-12-18T03:00:00.000Z";
    oldFile.prices[0]!.sellPerGram = 2_500_000;
    for (const price of oldFile.prices) {
      price.fetchedAt = "2026-12-18T02:55:00.000Z";
    }
    const oldPromise = oldStore
      .withLock(async () => {
        await oldStore.publish(oldFile, {
          today: "2026-12-18",
          now: state.now,
        });
        return "old";
      })
      .catch((error: unknown) => error);
    await renameStarted;

    state.now = new Date("2026-12-18T03:00:05.000Z");
    const newFile = structuredClone(oldFile);
    newFile.generatedAt = "2026-12-18T03:00:05.000Z";
    for (const price of newFile.prices) {
      price.fetchedAt = "2026-12-18T03:00:05.000Z";
    }
    newFile.prices[0]!.sellPerGram = 2_600_000;

    const newResult = await newStore.withLock(async () => {
      await newStore.publish(newFile, {
        today: "2026-12-18",
        now: state.now,
      });
      return "new";
    });
    expect(newResult).toEqual({ acquired: true, value: "new" });

    releaseRename();
    const oldError = await oldPromise;
    expect(oldError).toBeInstanceOf(Error);
    const published = JSON.parse(await nodeFs.readFile(primaryPath, "utf8"));
    const publishedBackup = JSON.parse(
      await nodeFs.readFile(backupPath, "utf8"),
    );
    expect(published).toEqual(newFile);
    expect(publishedBackup).toEqual(newFile);
    expect(published.prices[0]?.sellPerGram).toBe(2_600_000);
  });

  it("recovers legacy lock and recovery gate after a crash, even when both expired", async () => {
    const directory = await temporaryDirectory();
    const now = () => new Date("2026-12-18T03:00:00.000Z");
    const store = createFileGoldPriceStore({
      directory,
      clock: now,
      lockLeaseMs: 1_000,
    });
    const staleMetadata = JSON.stringify({
      owner: "crashed-owner",
      pid: 999_999,
      acquiredAt: "2026-12-18T02:00:00.000Z",
      expiresAt: "2026-12-18T02:30:00.000Z",
    });
    await nodeFs.writeFile(
      join(directory, "gold-prices.json.lock"),
      staleMetadata,
      "utf8",
    );
    await nodeFs.writeFile(
      join(directory, "gold-prices.json.lock.recover"),
      staleMetadata,
      "utf8",
    );

    const result = await store.withLock(async () => "recovered");

    expect(result).toEqual({ acquired: true, value: "recovered" });
    await expect(
      nodeFs.access(join(directory, "gold-prices.json.lock")),
    ).rejects.toThrow();
    await expect(
      nodeFs.access(join(directory, "gold-prices.json.lock.recover")),
    ).rejects.toThrow();
  });

  it("does not take over an active legacy recovery gate", async () => {
    const directory = await temporaryDirectory();
    const now = () => new Date("2026-12-18T03:00:00.000Z");
    const store = createFileGoldPriceStore({
      directory,
      clock: now,
      lockLeaseMs: 1_000,
    });
    await nodeFs.writeFile(
      join(directory, "gold-prices.json.lock.recover"),
      JSON.stringify({
        owner: "active-owner",
        pid: process.pid,
        acquiredAt: "2026-12-18T03:00:00.000Z",
        expiresAt: "2026-12-18T03:30:00.000Z",
      }),
      "utf8",
    );

    await expect(store.withLock(async () => "blocked")).resolves.toEqual({
      acquired: false,
    });
    await expect(
      nodeFs.access(join(directory, "gold-prices.json.lock.recover")),
    ).resolves.toBeUndefined();
  });

  it("recovers a crashed generation lock and restart job after takeover", async () => {
    const directory = await temporaryDirectory();
    const now = () => new Date("2026-12-18T03:00:00.000Z");
    const store = createFileGoldPriceStore({
      directory,
      clock: now,
      lockLeaseMs: 1_000,
    });
    const lockPath = join(directory, "gold-prices.json.lock.gen.1");
    await nodeFs.writeFile(
      lockPath,
      JSON.stringify({
        owner: "crashed-generation",
        pid: 999_999,
        acquiredAt: "2026-12-18T02:00:00.000Z",
        expiresAt: "2026-12-18T02:30:00.000Z",
      }),
      "utf8",
    );
    await nodeFs.writeFile(
      join(directory, "gold-prices.json.lock.recover"),
      JSON.stringify({
        owner: "crashed-recovery",
        pid: 999_998,
        acquiredAt: "2026-12-18T02:00:00.000Z",
        expiresAt: "2026-12-18T02:30:00.000Z",
      }),
      "utf8",
    );

    const first = await store.withLock(async () => "first");
    expect(first).toEqual({ acquired: true, value: "first" });
    await expect(nodeFs.access(lockPath)).rejects.toThrow();

    const restarted = createFileGoldPriceStore({
      directory,
      clock: now,
      lockLeaseMs: 1_000,
    });
    const second = await restarted.withLock(async () => "second");
    expect(second).toEqual({ acquired: true, value: "second" });
  });
});

describe("gold price store execution isolation and cleanup", () => {
  function newPriceFile(generatedAt: string, sellPerGram: number) {
    const file = structuredClone(completeGoldPrices);
    file.generatedAt = generatedAt;
    for (const price of file.prices) {
      price.fetchedAt = generatedAt;
    }
    file.prices[0]!.sellPerGram = sellPerGram;
    return file;
  }

  it("keeps lock ownership immutable for overlapping runs on the same store instance", async () => {
    const directory = await temporaryDirectory();
    const state = { now: new Date("2026-12-18T03:00:00.000Z") };
    const store = createFileGoldPriceStore({
      directory,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    });
    let markFirstAdapter: () => void = () => {};
    const firstAdapterStarted = new Promise<void>((resolve) => {
      markFirstAdapter = resolve;
    });
    let releaseFirstAdapter: () => void = () => {};
    const firstAdapterGate = new Promise<void>((resolve) => {
      releaseFirstAdapter = resolve;
    });
    let calls = 0;
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(async () => {
        calls++;
        if (calls === 1) {
          markFirstAdapter();
          await firstAdapterGate;
        }
        return { points: completePoints("2026-12-18") };
      }),
      store,
      clock: () => state.now,
    });

    const firstRun = job.run(at10);
    await firstAdapterStarted;
    state.now = new Date("2026-12-18T03:00:05.000Z");

    const newFile = newPriceFile("2026-12-18T03:00:05.000Z", 2_600_000);
    let markSecondPublished: () => void = () => {};
    const secondPublished = new Promise<void>((resolve) => {
      markSecondPublished = resolve;
    });
    let releaseSecond: () => void = () => {};
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    const secondRun = store.withLock(async () => {
      await store.publish(newFile, {
        today: "2026-12-18",
        now: state.now,
      });
      markSecondPublished();
      await secondGate;
      return "second";
    });
    await secondPublished;

    releaseFirstAdapter();
    const firstReport = await firstRun;
    expect(firstReport).toMatchObject({
      status: "failed",
      failureKind: "storage",
      published: false,
      reason: "Gagal menerbitkan berkas harga.",
    });
    const primaryPath = join(directory, "gold-prices.json");
    const backupPath = join(directory, "gold-prices.json.last-valid");
    expect(JSON.parse(await nodeFs.readFile(primaryPath, "utf8"))).toEqual(
      newFile,
    );
    expect(JSON.parse(await nodeFs.readFile(backupPath, "utf8"))).toEqual(
      newFile,
    );
    expect(
      JSON.parse(await nodeFs.readFile(primaryPath, "utf8")).prices[0]
        .sellPerGram,
    ).toBe(2_600_000);

    releaseSecond();
    await expect(secondRun).resolves.toEqual({
      acquired: true,
      value: "second",
    });
  });

  it("makes read outside a lock side-effect free when falling back to backup", async () => {
    const directory = await temporaryDirectory();
    const primaryPath = join(directory, "gold-prices.json");
    const backupPath = join(directory, "gold-prices.json.last-valid");
    await nodeFs.writeFile(primaryPath, "bukan json", "utf8");
    await nodeFs.writeFile(
      backupPath,
      JSON.stringify(completeGoldPrices),
      "utf8",
    );
    const store = createFileGoldPriceStore({
      directory,
      clock: () => new Date("2026-12-18T03:05:00.000Z"),
    });

    const fallback = await store.read("2026-12-18");

    expect(fallback).toEqual(completeGoldPrices);
    expect(await nodeFs.readFile(primaryPath, "utf8")).toBe("bukan json");
  });

  it("fences backup restoration inside a lock from a newer publication", async () => {
    const directory = await temporaryDirectory();
    const primaryPath = join(directory, "gold-prices.json");
    const backupPath = join(directory, "gold-prices.json.last-valid");
    await nodeFs.writeFile(primaryPath, "bukan json", "utf8");
    await nodeFs.writeFile(
      backupPath,
      JSON.stringify(completeGoldPrices),
      "utf8",
    );
    const state = { now: new Date("2026-12-18T03:00:00.000Z") };
    let markRenameStarted: () => void = () => {};
    const renameStarted = new Promise<void>((resolve) => {
      markRenameStarted = resolve;
    });
    let releaseRename: () => void = () => {};
    const renameGate = new Promise<void>((resolve) => {
      releaseRename = resolve;
    });
    let paused = false;
    const oldFs: GoldPriceFileSystem = {
      mkdir: nodeFs.mkdir,
      readFile: nodeFs.readFile,
      readdir: nodeFs.readdir,
      writeFile: nodeFs.writeFile,
      unlink: nodeFs.unlink,
      open: nodeFs.open,
      stat: nodeFs.stat,
      rename: async (from, to) => {
        if (!paused && String(to) === primaryPath) {
          paused = true;
          markRenameStarted();
          await renameGate;
        }
        return nodeFs.rename(from, to);
      },
    };
    const oldStore = createFileGoldPriceStore({
      directory,
      fs: oldFs,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    });
    const newStore = createFileGoldPriceStore({
      directory,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    });
    const oldRead = oldStore
      .withLock(() => oldStore.read("2026-12-18", state.now))
      .catch((error: unknown) => error);
    await renameStarted;

    state.now = new Date("2026-12-18T03:00:05.000Z");
    const newFile = newPriceFile("2026-12-18T03:00:05.000Z", 2_600_000);
    await expect(
      newStore.withLock(async () => {
        await newStore.publish(newFile, {
          today: "2026-12-18",
          now: state.now,
        });
        return "new";
      }),
    ).resolves.toEqual({ acquired: true, value: "new" });

    releaseRename();
    const oldResult = await oldRead;
    expect(oldResult).toMatchObject({ acquired: true });
    expect(JSON.parse(await nodeFs.readFile(primaryPath, "utf8"))).toEqual(
      newFile,
    );
    expect(JSON.parse(await nodeFs.readFile(backupPath, "utf8"))).toEqual(
      newFile,
    );
  });

  it("keeps the actual job report when onReport throws once", async () => {
    const directory = await temporaryDirectory();
    const store = createFileGoldPriceStore({ directory });
    const reports: unknown[] = [];
    let thrown = false;
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => ({
        points: completePoints("2026-12-18"),
      })),
      store,
      onReport: (report) => {
        reports.push(report);
        if (!thrown) {
          thrown = true;
          throw new Error("monitoring failure");
        }
      },
    });

    const report = await job.run(at10);

    expect(report).toMatchObject({
      status: "completed",
      failureKind: null,
      published: true,
    });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      status: "completed",
      published: true,
    });
    const expected = structuredClone(completeGoldPrices);
    for (const price of expected.prices) {
      price.fetchedAt = at10.toISOString();
    }
    expect(
      JSON.parse(
        await nodeFs.readFile(join(directory, "gold-prices.json"), "utf8"),
      ),
    ).toEqual(expected);
  });

  it("keeps the actual job report when releasing the lock fails after publication", async () => {
    const directory = await temporaryDirectory();
    const failingFs: GoldPriceFileSystem = {
      mkdir: nodeFs.mkdir,
      readFile: nodeFs.readFile,
      readdir: nodeFs.readdir,
      unlink: nodeFs.unlink,
      open: nodeFs.open,
      stat: nodeFs.stat,
      rename: nodeFs.rename,
      writeFile: (async (path: string, data: string, options?: unknown) => {
        if (
          String(path).includes(".lock.gen.") &&
          typeof data === "string" &&
          data.includes('"released":true')
        ) {
          throw Object.assign(new Error("cleanup failure"), { code: "EIO" });
        }
        return nodeFs.writeFile(path, data, options as never);
      }) as unknown as GoldPriceFileSystem["writeFile"],
    };
    const store = createFileGoldPriceStore({ directory, fs: failingFs });
    const reports: unknown[] = [];
    const job = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => ({
        points: completePoints("2026-12-18"),
      })),
      store,
      onReport: (report) => {
        reports.push(report);
      },
    });

    const report = await job.run(at10);

    expect(report).toMatchObject({
      status: "completed",
      failureKind: null,
      published: true,
    });
    expect(reports).toHaveLength(1);
    const expected = structuredClone(completeGoldPrices);
    for (const price of expected.prices) {
      price.fetchedAt = at10.toISOString();
    }
    expect(
      JSON.parse(
        await nodeFs.readFile(join(directory, "gold-prices.json"), "utf8"),
      ),
    ).toEqual(expected);
  });
});

describe("gold price restore and backup sync fencing", () => {
  function newPriceFile(generatedAt: string, sellPerGram: number) {
    const file = structuredClone(completeGoldPrices);
    file.generatedAt = generatedAt;
    for (const price of file.prices) {
      price.fetchedAt = generatedAt;
    }
    file.prices[0]!.sellPerGram = sellPerGram;
    return file;
  }

  it("fences backup restoration delayed before writing its temp file", async () => {
    const directory = await temporaryDirectory();
    const primaryPath = join(directory, "gold-prices.json");
    const backupPath = join(directory, "gold-prices.json.last-valid");
    await nodeFs.writeFile(primaryPath, "bukan json", "utf8");
    await nodeFs.writeFile(
      backupPath,
      JSON.stringify(completeGoldPrices),
      "utf8",
    );
    const state = { now: new Date("2026-12-18T03:00:00.000Z") };
    let markWriteStarted: () => void = () => {};
    const writeStarted = new Promise<void>((resolve) => {
      markWriteStarted = resolve;
    });
    let releaseWrite: () => void = () => {};
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    let paused = false;
    const oldFs: GoldPriceFileSystem = {
      mkdir: nodeFs.mkdir,
      readFile: nodeFs.readFile,
      readdir: nodeFs.readdir,
      unlink: nodeFs.unlink,
      open: nodeFs.open,
      stat: nodeFs.stat,
      rename: nodeFs.rename,
      writeFile: (async (path: string, data: string, options?: unknown) => {
        if (
          !paused &&
          String(path).startsWith(`${primaryPath}.`) &&
          String(path).endsWith(".tmp")
        ) {
          paused = true;
          markWriteStarted();
          await writeGate;
        }
        return nodeFs.writeFile(path, data, options as never);
      }) as unknown as GoldPriceFileSystem["writeFile"],
    };
    const oldStore = createFileGoldPriceStore({
      directory,
      fs: oldFs,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    });
    const newStore = createFileGoldPriceStore({
      directory,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    });
    const oldRead = oldStore
      .withLock(() => oldStore.read("2026-12-18", state.now))
      .catch((error: unknown) => error);
    await writeStarted;

    state.now = new Date("2026-12-18T03:00:05.000Z");
    const newFile = newPriceFile("2026-12-18T03:00:05.000Z", 2_600_000);
    await expect(
      newStore.withLock(async () => {
        await newStore.publish(newFile, {
          today: "2026-12-18",
          now: state.now,
        });
        return "new";
      }),
    ).resolves.toEqual({ acquired: true, value: "new" });

    releaseWrite();
    const oldResult = await oldRead;
    expect(oldResult).toMatchObject({ acquired: true });
    expect(JSON.parse(await nodeFs.readFile(primaryPath, "utf8"))).toEqual(
      newFile,
    );
    expect(JSON.parse(await nodeFs.readFile(backupPath, "utf8"))).toEqual(
      newFile,
    );
    expect(
      JSON.parse(await nodeFs.readFile(primaryPath, "utf8")).prices[0]
        .sellPerGram,
    ).toBe(2_600_000);
  });

  it("keeps publication success when lease expires after primary rename before backup sync", async () => {
    const directory = await temporaryDirectory();
    const primaryPath = join(directory, "gold-prices.json");
    const backupPath = join(directory, "gold-prices.json.last-valid");
    const state = { now: new Date("2026-12-18T03:00:00.000Z") };
    let markPrimaryRenamed: () => void = () => {};
    const primaryRenamed = new Promise<void>((resolve) => {
      markPrimaryRenamed = resolve;
    });
    let releaseBackup: () => void = () => {};
    const backupGate = new Promise<void>((resolve) => {
      releaseBackup = resolve;
    });
    let paused = false;
    const oldFs: GoldPriceFileSystem = {
      mkdir: nodeFs.mkdir,
      readFile: nodeFs.readFile,
      readdir: nodeFs.readdir,
      writeFile: nodeFs.writeFile,
      unlink: nodeFs.unlink,
      open: nodeFs.open,
      stat: nodeFs.stat,
      rename: async (from, to) => {
        if (!paused && String(to) === primaryPath) {
          const result = await nodeFs.rename(from, to);
          paused = true;
          markPrimaryRenamed();
          await backupGate;
          return result;
        }
        return nodeFs.rename(from, to);
      },
    };
    const oldStore = createFileGoldPriceStore({
      directory,
      fs: oldFs,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    });
    const newStore = createFileGoldPriceStore({
      directory,
      clock: () => state.now,
      lockLeaseMs: 1_000,
    });
    const oldJob = createGoldPriceJob({
      adapter: createFixtureGoldPriceAdapter(() => ({
        points: completePoints("2026-12-18"),
      })),
      store: oldStore,
      clock: () => state.now,
    });
    const oldReport = oldJob.run(at10);
    await primaryRenamed;

    state.now = new Date("2026-12-18T03:00:05.000Z");
    const newFile = newPriceFile("2026-12-18T03:00:05.000Z", 2_600_000);
    await expect(
      newStore.withLock(async () => {
        await newStore.publish(newFile, {
          today: "2026-12-18",
          now: state.now,
        });
        return "new";
      }),
    ).resolves.toEqual({ acquired: true, value: "new" });

    releaseBackup();
    const report = await oldReport;
    expect(report).toMatchObject({
      status: "completed",
      failureKind: null,
      published: true,
    });
    expect(JSON.parse(await nodeFs.readFile(primaryPath, "utf8"))).toEqual(
      newFile,
    );
    expect(JSON.parse(await nodeFs.readFile(backupPath, "utf8"))).toEqual(
      newFile,
    );
    expect(
      JSON.parse(await nodeFs.readFile(primaryPath, "utf8")).prices[0]
        .sellPerGram,
    ).toBe(2_600_000);
  });
});
