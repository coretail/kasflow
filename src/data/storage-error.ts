import { ZodError } from "zod";

const messages = {
  invalid: "Data tidak valid. Periksa kembali isian Anda.",
  stale: "Data sudah berubah. Muat ulang sebelum menyimpan kembali.",
  duplicate: "Data dengan identitas yang sama sudah ada.",
  "category-name": "Isi nama kategori.",
  "category-duplicate":
    "Nama kategori sudah dipakai untuk jenis ini, termasuk dalam arsip.",
  "category-system": "Kategori sistem tidak dapat diubah atau diarsipkan.",
  "profile-exists":
    "Profil sudah dibuat. Buka Pengaturan untuk mengelola rekening.",
  "profile-required": "Mulai dari saldo awal sebelum menambah rekening.",
  "account-archived": "Rekening ini sudah diarsipkan.",
  "nonzero-balance": "Rekening hanya dapat diarsipkan jika saldo aktual Rp0.",
  "opening-date-locked":
    "Tanggal awal terkunci karena rekening sudah memiliki mutasi.",
  "balance-changed":
    "Saldo berubah sejak pratinjau. Tinjau kembali sebelum menyimpan.",
  "liability-locked":
    "Tagihan ini sudah memiliki pembayaran. Batalkan pembayaran terkait sebelum mengubah struktur atau menghapus tagihan.",
  quota: "Penyimpanan browser penuh. Kosongkan ruang, lalu coba lagi.",
  upgrade:
    "Pembaruan penyimpanan belum berhasil. Tutup tab KasFlow lain, lalu coba lagi.",
  unavailable:
    "Penyimpanan lokal belum dapat dibuka. Periksa pengaturan browser, lalu coba lagi.",
  storage: "Penyimpanan tidak dapat diakses. Coba lagi.",
};

export class StorageError extends Error {
  readonly code: keyof typeof messages;

  constructor(code: keyof typeof messages, cause?: unknown) {
    super(messages[code], { cause });
    this.name = "StorageError";
    this.code = code;
  }
}

function errorNames(error: unknown): Set<string> {
  const names = new Set<string>();
  const seen = new Set<unknown>();
  const queue = [error];
  while (queue.length > 0) {
    const next = queue.pop();
    if (!next || typeof next !== "object" || seen.has(next)) continue;
    seen.add(next);
    if ("name" in next && typeof next.name === "string") names.add(next.name);
    if ("cause" in next) queue.push(next.cause);
    if ("inner" in next) queue.push(next.inner);
  }
  return names;
}

export function asStorageError(error: unknown): StorageError {
  if (error instanceof StorageError) return error;
  if (error instanceof ZodError) return new StorageError("invalid", error);

  const names = errorNames(error);
  if (names.has("QuotaExceededError")) return new StorageError("quota", error);
  if (names.has("ConstraintError")) return new StorageError("duplicate", error);
  if (names.has("UpgradeError") || names.has("VersionError")) {
    return new StorageError("upgrade", error);
  }
  if (
    names.has("MissingAPIError") ||
    names.has("SecurityError") ||
    names.has("InvalidStateError") ||
    names.has("OpenFailedError")
  ) {
    return new StorageError("unavailable", error);
  }
  return new StorageError("storage", error);
}
