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
  "mkdir" | "readFile" | "writeFile" | "rename" | "unlink" | "open"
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

export function createFileGoldPriceStore({
  directory,
  fileName = DEFAULT_FILE_NAME,
  fs = nodeFs,
}: FileGoldPriceStoreOptions): GoldPriceStore {
  const primaryPath = join(directory, fileName);
  const backupPath = join(directory, `${fileName}.last-valid`);
  const lockPath = join(directory, `${fileName}.lock`);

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

  return {
    async withLock(work) {
      await fs.mkdir(directory, { recursive: true });
      let handle;
      try {
        handle = await fs.open(lockPath, "wx");
      } catch (error) {
        if (errorCode(error) === "EEXIST") return { acquired: false };
        throw error;
      }
      try {
        try {
          await handle.writeFile(`${process.pid}\n`, "utf8");
        } finally {
          await handle.close();
        }
        const value = await work();
        return { acquired: true, value };
      } finally {
        await cleanupTemp(fs, lockPath);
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
