import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import * as nodeFs from "node:fs/promises";
import { join } from "node:path";
import {
  parseGoldPrices,
  parseGoldPricesJson,
  type GoldPricesFile,
} from "../domain/gold-prices";

export type GoldPriceFileSystem = Pick<
  typeof nodeFs,
  | "mkdir"
  | "readFile"
  | "readdir"
  | "writeFile"
  | "rename"
  | "unlink"
  | "open"
  | "stat"
>;

export interface GoldPriceStore {
  withLock<T>(
    work: () => Promise<T>,
  ): Promise<{ acquired: true; value: T } | { acquired: false }>;
  read(today: string, now?: Date): Promise<GoldPricesFile | null>;
  publish(
    file: GoldPricesFile,
    options: { today: string; now?: Date },
  ): Promise<void>;
}

export interface FileGoldPriceStoreOptions {
  directory: string;
  fileName?: string;
  fs?: GoldPriceFileSystem;
  clock?: () => Date;
  lockLeaseMs?: number;
}

export const GOLD_PRICE_LOCK_LEASE_MS = 30 * 60 * 1000;

interface LockMetadata {
  owner: string;
  pid: number;
  acquiredAt: string;
  expiresAt: string;
  released?: boolean;
}

interface GenerationLock {
  generation: number;
  path: string;
}

interface ActiveLock extends GenerationLock {
  owner: string;
}

const DEFAULT_FILE_NAME = "gold-prices.json";

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

function serialize(file: GoldPricesFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

async function cleanupTemp(fs: GoldPriceFileSystem, path: string) {
  try {
    await fs.unlink(path);
  } catch {
    // Preserve the original error and ignore cleanup failures.
  }
}

function parseLockMetadata(raw: string): LockMetadata | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null) return null;
    const metadata = value as Record<string, unknown>;
    if (
      typeof metadata.owner !== "string" ||
      metadata.owner.length === 0 ||
      typeof metadata.pid !== "number" ||
      typeof metadata.acquiredAt !== "string" ||
      typeof metadata.expiresAt !== "string" ||
      !Number.isFinite(Date.parse(metadata.acquiredAt)) ||
      !Number.isFinite(Date.parse(metadata.expiresAt))
    ) {
      return null;
    }
    return {
      owner: metadata.owner,
      pid: metadata.pid,
      acquiredAt: metadata.acquiredAt,
      expiresAt: metadata.expiresAt,
      released: metadata.released === true,
    };
  } catch {
    return null;
  }
}

export function createFileGoldPriceStore({
  directory,
  fileName = DEFAULT_FILE_NAME,
  fs = nodeFs,
  clock = () => new Date(),
  lockLeaseMs = GOLD_PRICE_LOCK_LEASE_MS,
}: FileGoldPriceStoreOptions): GoldPriceStore {
  const primaryPath = join(directory, fileName);
  const backupPath = join(directory, `${fileName}.last-valid`);
  const legacyLockPath = join(directory, `${fileName}.lock`);
  const legacyRecoveryPath = `${legacyLockPath}.recover`;
  const generationPrefix = `${fileName}.lock.gen.`;
  const lockContext = new AsyncLocalStorage<ActiveLock>();

  type ReadState =
    | { status: "valid"; file: GoldPricesFile; raw: string }
    | { status: "missing" }
    | { status: "invalid"; reason: string };

  function tempPaths(owner: string) {
    return {
      primaryTemp: `${primaryPath}.${owner}.tmp`,
      backupTemp: `${backupPath}.${owner}.tmp`,
    };
  }

  async function removeOwnerTempFiles(owner: string) {
    const { primaryTemp, backupTemp } = tempPaths(owner);
    for (const path of [primaryTemp, backupTemp]) {
      try {
        await fs.unlink(path);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") throw error;
      }
    }
  }

  async function writeRawAtomically(
    target: string,
    raw: string,
    owner?: string,
    beforeRename?: () => Promise<void>,
  ) {
    const temp = owner
      ? `${target}.${owner}.tmp`
      : `${target}.${process.pid}.${randomUUID()}.tmp`;
    let pending = false;
    try {
      await fs.writeFile(temp, raw, { encoding: "utf8", flag: "wx" });
      pending = true;
      if (beforeRename) await beforeRename();
      await fs.rename(temp, target);
      pending = false;
    } finally {
      if (pending) await cleanupTemp(fs, temp);
    }
  }

  async function readPath(
    path: string,
    today: string,
    now?: Date,
  ): Promise<ReadState> {
    let raw: string;
    try {
      raw = await fs.readFile(path, "utf8");
    } catch (error) {
      if (errorCode(error) === "ENOENT") return { status: "missing" };
      throw error;
    }
    try {
      return {
        status: "valid",
        file: parseGoldPricesJson(raw, { today, now }),
        raw,
      };
    } catch (error) {
      return {
        status: "invalid",
        reason: error instanceof Error ? error.message : "Berkas tidak valid.",
      };
    }
  }

  function lockRaw(owner: string, now: Date, released = false): string {
    const metadata: LockMetadata = {
      owner,
      pid: process.pid,
      acquiredAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + lockLeaseMs).toISOString(),
      ...(released ? { released: true } : {}),
    };
    return JSON.stringify(metadata);
  }

  async function readFileIfExists(path: string): Promise<string | null> {
    try {
      return await fs.readFile(path, "utf8");
    } catch (error) {
      if (errorCode(error) === "ENOENT") return null;
      throw error;
    }
  }

  async function lockIsStale(
    raw: string,
    path: string,
    now: Date,
  ): Promise<boolean> {
    const metadata = parseLockMetadata(raw);
    if (metadata) {
      return (
        metadata.released === true ||
        Date.parse(metadata.expiresAt) <= now.getTime()
      );
    }
    try {
      const stats = await fs.stat(path);
      return now.getTime() - stats.mtimeMs > lockLeaseMs;
    } catch (error) {
      if (errorCode(error) === "ENOENT") return false;
      throw error;
    }
  }

  function generationPath(generation: number): string {
    return join(directory, `${generationPrefix}${generation}`);
  }

  async function listGenerationLocks(): Promise<GenerationLock[]> {
    let names: string[];
    try {
      names = await fs.readdir(directory);
    } catch (error) {
      if (errorCode(error) === "ENOENT") return [];
      throw error;
    }
    const locks: GenerationLock[] = [];
    for (const name of names) {
      if (!name.startsWith(generationPrefix)) continue;
      const suffix = name.slice(generationPrefix.length);
      if (!/^\d+$/.test(suffix)) continue;
      const generation = Number(suffix);
      if (!Number.isSafeInteger(generation) || generation < 1) continue;
      locks.push({ generation, path: join(directory, name) });
    }
    return locks.sort((a, b) => b.generation - a.generation);
  }

  async function createGenerationLock(
    generation: number,
    owner: string,
    now: Date,
  ): Promise<GenerationLock | null> {
    const path = generationPath(generation);
    try {
      await fs.writeFile(path, lockRaw(owner, now), {
        encoding: "utf8",
        flag: "wx",
      });
      return { generation, path };
    } catch (error) {
      if (errorCode(error) === "EEXIST") return null;
      throw error;
    }
  }

  async function removeLegacyPath(path: string): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await fs.unlink(path);
        return;
      } catch (error) {
        const code = errorCode(error);
        if (code === "ENOENT") return;
        if (
          (code === "EPERM" || code === "EACCES") &&
          (await readFileIfExists(path)) === null
        ) {
          return;
        }
        if (attempt === 2) throw error;
      }
    }
  }

  async function recoverLegacyLocks(now: Date): Promise<boolean> {
    for (const path of [legacyLockPath, legacyRecoveryPath]) {
      const raw = await readFileIfExists(path);
      if (raw === null) continue;
      if (!(await lockIsStale(raw, path, now))) return false;
      const metadata = parseLockMetadata(raw);
      if (metadata) await removeOwnerTempFiles(metadata.owner);
      await removeLegacyPath(path);
    }
    return true;
  }

  async function tryAcquireLock(
    owner: string,
    now: Date,
  ): Promise<GenerationLock | null> {
    if (!(await recoverLegacyLocks(now))) return null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const locks = await listGenerationLocks();
      const highest = locks[0];
      if (!highest) {
        const created = await createGenerationLock(1, owner, now);
        if (created) return created;
        continue;
      }
      const raw = await readFileIfExists(highest.path);
      if (raw === null) continue;
      if (!(await lockIsStale(raw, highest.path, now))) return null;
      const metadata = parseLockMetadata(raw);
      if (metadata) await removeOwnerTempFiles(metadata.owner);
      const created = await createGenerationLock(
        highest.generation + 1,
        owner,
        now,
      );
      if (!created) continue;
      for (const oldLock of locks) {
        await cleanupTemp(fs, oldLock.path);
      }
      return created;
    }
    return null;
  }

  async function releaseLock(lock: ActiveLock) {
    const current = await readFileIfExists(lock.path);
    if (current === null) return;
    const metadata = parseLockMetadata(current);
    if (metadata?.owner !== lock.owner) return;
    try {
      await fs.writeFile(lock.path, lockRaw(lock.owner, clock(), true), {
        encoding: "utf8",
      });
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
  }

  async function assertLockOwned(own: ActiveLock) {
    const locks = await listGenerationLocks();
    const highest = locks[0];
    if (
      !highest ||
      highest.generation !== own.generation ||
      highest.path !== own.path
    ) {
      throw new Error("Kepemilikan lock publikasi hilang.");
    }
    const current = await readFileIfExists(own.path);
    const metadata = current === null ? null : parseLockMetadata(current);
    if (
      !metadata ||
      metadata.owner !== own.owner ||
      metadata.released === true ||
      Date.parse(metadata.expiresAt) <= clock().getTime()
    ) {
      throw new Error("Kepemilikan lock publikasi hilang.");
    }
  }

  return {
    async withLock(work) {
      await fs.mkdir(directory, { recursive: true });
      const owner = randomUUID();
      const now = clock();
      const acquired = await tryAcquireLock(owner, now);
      if (!acquired) return { acquired: false };
      const lock: ActiveLock = { ...acquired, owner };
      return lockContext.run(lock, async () => {
        try {
          const value = await work();
          return { acquired: true as const, value };
        } finally {
          try {
            await releaseLock(lock);
          } catch {
            // Cleanup failure must not change the actual publication result;
            // the lease lets the next run recover the tombstone.
          }
        }
      });
    },

    async read(today, now) {
      const primary = await readPath(primaryPath, today, now);
      if (primary.status === "valid") return primary.file;
      const backup = await readPath(backupPath, today, now);
      if (backup.status === "valid") {
        const lock = lockContext.getStore();
        if (lock) {
          try {
            await assertLockOwned(lock);
            await writeRawAtomically(primaryPath, backup.raw, lock.owner, () =>
              assertLockOwned(lock),
            );
          } catch {
            // Keep serving the valid backup without overwriting a newer file.
          }
        }
        return backup.file;
      }
      if (primary.status === "invalid" || backup.status === "invalid") {
        throw new RangeError(
          "Berkas harga tersimpan tidak valid dan tidak ada versi cadangan yang valid.",
        );
      }
      return null;
    },

    async publish(file, { today, now }) {
      const validated = parseGoldPrices(file, { today, now });
      const content = serialize(validated);
      const lock = lockContext.getStore();
      if (!lock) {
        throw new Error("Publikasi memerlukan lock aktif.");
      }
      const owner = lock.owner;
      await assertLockOwned(lock);
      await fs.mkdir(directory, { recursive: true });

      const { primaryTemp, backupTemp } = tempPaths(owner);
      let primaryPending = false;
      let backupPending = false;

      try {
        await fs.writeFile(primaryTemp, content, {
          encoding: "utf8",
          flag: "wx",
        });
        primaryPending = true;
        await fs.writeFile(backupTemp, content, {
          encoding: "utf8",
          flag: "wx",
        });
        backupPending = true;

        await assertLockOwned(lock);
        await fs.rename(primaryTemp, primaryPath);
        primaryPending = false;

        try {
          await assertLockOwned(lock);
          await fs.rename(backupTemp, backupPath);
          backupPending = false;
        } catch {
          // Primary rename is the publication commit point. A backup sync
          // failure after that point must not change job status, and an old
          // owner must not overwrite a newer backup.
          await cleanupTemp(fs, backupTemp);
          backupPending = false;
        }
      } catch (error) {
        if (primaryPending) await cleanupTemp(fs, primaryTemp);
        if (backupPending) await cleanupTemp(fs, backupTemp);
        throw error;
      }
    },
  };
}
