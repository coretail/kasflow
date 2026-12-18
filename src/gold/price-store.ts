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
  "mkdir" | "readFile" | "writeFile" | "rename" | "unlink" | "open" | "stat"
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
  const lockPath = join(directory, `${fileName}.lock`);
  const recoveryPath = `${lockPath}.recover`;
  let activeLock: { owner: string } | null = null;

  type ReadState =
    | { status: "valid"; file: GoldPricesFile; raw: string }
    | { status: "missing" }
    | { status: "invalid"; reason: string };

  async function writeRawAtomically(target: string, raw: string) {
    const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    let pending = false;
    try {
      await fs.writeFile(temp, raw, { encoding: "utf8", flag: "wx" });
      pending = true;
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

  function lockRaw(owner: string, now: Date): string {
    const metadata: LockMetadata = {
      owner,
      pid: process.pid,
      acquiredAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + lockLeaseMs).toISOString(),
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

  async function lockIsStale(raw: string, now: Date): Promise<boolean> {
    const metadata = parseLockMetadata(raw);
    if (metadata) return Date.parse(metadata.expiresAt) <= now.getTime();
    try {
      const stats = await fs.stat(lockPath);
      return now.getTime() - stats.mtimeMs > lockLeaseMs;
    } catch (error) {
      if (errorCode(error) === "ENOENT") return false;
      throw error;
    }
  }

  async function withRecoveryGate<T>(
    owner: string,
    now: Date,
    work: () => Promise<T>,
  ): Promise<T | undefined> {
    try {
      await fs.writeFile(recoveryPath, lockRaw(owner, now), {
        encoding: "utf8",
        flag: "wx",
      });
    } catch (error) {
      if (errorCode(error) === "EEXIST") return undefined;
      throw error;
    }
    try {
      return await work();
    } finally {
      await cleanupTemp(fs, recoveryPath);
    }
  }

  async function tryAcquireLock(owner: string, now: Date): Promise<boolean> {
    const raw = lockRaw(owner, now);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await fs.writeFile(lockPath, raw, { encoding: "utf8", flag: "wx" });
        return true;
      } catch (error) {
        if (errorCode(error) !== "EEXIST") throw error;
      }
      const current = await readFileIfExists(lockPath);
      if (current === null) continue;
      if (!(await lockIsStale(current, now))) return false;
      const recovered = await withRecoveryGate(owner, now, async () => {
        const stillThere = await readFileIfExists(lockPath);
        if (stillThere === null) return false;
        if (stillThere !== current) return false;
        if (!(await lockIsStale(stillThere, now))) return false;
        try {
          await fs.unlink(lockPath);
        } catch (error) {
          if (errorCode(error) !== "ENOENT") throw error;
        }
        try {
          await fs.writeFile(lockPath, raw, { encoding: "utf8", flag: "wx" });
          return true;
        } catch (error) {
          if (errorCode(error) === "EEXIST") return false;
          throw error;
        }
      });
      if (recovered === true) return true;
      if (recovered === undefined) return false;
    }
    return false;
  }

  async function releaseLock(owner: string) {
    const now = clock();
    const released = await withRecoveryGate(owner, now, async () => {
      const current = await readFileIfExists(lockPath);
      if (current === null) return;
      const metadata = parseLockMetadata(current);
      if (metadata?.owner !== owner) return;
      try {
        await fs.unlink(lockPath);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") throw error;
      }
    });
    if (released === undefined) {
      // Another process is currently recovering; never remove a lock blindly.
      return;
    }
  }

  async function assertLockOwned() {
    if (!activeLock) {
      throw new Error("Publikasi memerlukan lock aktif.");
    }
    const current = await readFileIfExists(lockPath);
    const metadata = current === null ? null : parseLockMetadata(current);
    if (metadata?.owner !== activeLock.owner) {
      throw new Error("Kepemilikan lock publikasi hilang.");
    }
  }

  return {
    async withLock(work) {
      await fs.mkdir(directory, { recursive: true });
      const owner = randomUUID();
      const now = clock();
      if (!(await tryAcquireLock(owner, now))) return { acquired: false };
      activeLock = { owner };
      try {
        const value = await work();
        return { acquired: true, value };
      } finally {
        activeLock = null;
        await releaseLock(owner);
      }
    },

    async read(today, now) {
      const primary = await readPath(primaryPath, today, now);
      if (primary.status === "valid") return primary.file;
      const backup = await readPath(backupPath, today, now);
      if (backup.status === "valid") {
        try {
          await writeRawAtomically(primaryPath, backup.raw);
        } catch {
          // Keep serving the valid backup when restoration cannot be written.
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
      await assertLockOwned();
      await fs.mkdir(directory, { recursive: true });

      const suffix = `${process.pid}.${randomUUID()}.tmp`;
      const primaryTemp = `${primaryPath}.${suffix}`;
      const backupTemp = `${backupPath}.${suffix}`;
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

        await assertLockOwned();
        await fs.rename(primaryTemp, primaryPath);
        primaryPending = false;

        try {
          await fs.rename(backupTemp, backupPath);
          backupPending = false;
        } catch {
          // The primary publication is already committed; keep the previous
          // valid backup rather than reporting a false failure.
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
