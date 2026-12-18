import { z } from "zod";
import { goldTransactionAmount, normalizeGoldBrand } from "../domain/gold";

export const idSchema = z.uuid();
export const revisionSchema = z.int().positive();
const calendarDate = z.iso.date().refine((date) => date >= "0001-01-01", {
  message: "Tanggal harus berada antara tahun 0001 dan 9999.",
});
const timestamp = z.iso.datetime();
const name = z.string().trim().min(1);
const amount = z.int().positive();
const nonnegativeAmount = z.int().nonnegative();
const categoryKind = z.enum(["income", "expense"]);
const goldBrand = z
  .string()
  .min(1)
  .refine(
    (value) => {
      try {
        return value === normalizeGoldBrand(value);
      } catch {
        return false;
      }
    },
    {
      message: "Nama merek harus dinormalisasi.",
    },
  );

const metadata = {
  id: idSchema,
  createdAt: timestamp,
  updatedAt: timestamp,
  revision: revisionSchema,
};

const cashFields = {
  ...metadata,
  accountId: idSchema,
  amount,
  date: calendarDate,
  title: name,
  notes: z.string().nullable(),
  gold: z.null(),
};

const transaction = z.discriminatedUnion("kind", [
  z.strictObject({
    ...cashFields,
    kind: categoryKind,
    categoryId: idSchema,
    destinationId: z.null(),
    liabilityId: z.null(),
    fee: z.literal(0),
  }),
  z
    .strictObject({
      ...cashFields,
      kind: z.literal("transfer"),
      destinationId: idSchema,
      categoryId: z.null(),
      liabilityId: z.null(),
      fee: nonnegativeAmount,
    })
    .refine((row) => row.accountId !== row.destinationId, {
      path: ["destinationId"],
      message: "Rekening tujuan harus berbeda dari rekening asal.",
    }),
  z.strictObject({
    ...cashFields,
    kind: z.enum(["loan_in", "repayment"]),
    liabilityId: idSchema,
    categoryId: z.null(),
    destinationId: z.null(),
    fee: z.literal(0),
  }),
  z
    .strictObject({
      ...cashFields,
      kind: z.enum(["gold_buy", "gold_sell"]),
      gold: z.strictObject({
        brand: goldBrand,
        weightUnits: amount,
        pricePerGram: amount,
      }),
      liabilityId: z.null(),
      categoryId: z.null(),
      destinationId: z.null(),
      fee: z.literal(0),
    })
    .refine(
      (row) => {
        try {
          return (
            row.amount ===
            goldTransactionAmount(row.gold.weightUnits, row.gold.pricePerGram)
          );
        } catch {
          return false;
        }
      },
      { path: ["amount"], message: "Total emas tidak sesuai berat dan harga." },
    ),
]);

export const entitySchemas = {
  goldOpenings: z.strictObject({
    ...metadata,
    brand: goldBrand,
    weightUnits: amount,
    openingCost: amount.nullable(),
  }),
  goldManualPrices: z.strictObject({
    ...metadata,
    brand: goldBrand,
    publishedDate: calendarDate,
    buybackPerGram: amount,
  }),
  accounts: z.strictObject({
    ...metadata,
    name,
    openingBalance: z.int(),
    openingDate: calendarDate,
    archivedAt: timestamp.nullable(),
  }),
  categories: z.strictObject({
    ...metadata,
    name,
    kind: categoryKind,
    systemKey: name.nullable(),
    archivedAt: timestamp.nullable(),
  }),
  transactions: transaction,
  liabilities: z.strictObject({
    ...metadata,
    kind: z.enum(["debt", "paylater"]),
    origin: z.enum(["new", "existing"]),
    party: name,
    title: name,
    recordedDate: calendarDate,
    totalDue: amount,
    term: z.int().positive(),
    firstDueDate: calendarDate.nullable(),
  }),
  installments: z.strictObject({
    ...metadata,
    liabilityId: idSchema,
    sequence: z.int().positive(),
    dueDate: calendarDate.nullable(),
    amount,
  }),
  payments: z.strictObject({
    ...metadata,
    liabilityId: idSchema,
    transactionId: idSchema,
  }),
  settings: z.strictObject({
    ...metadata,
    scope: z.literal("local"),
    startDate: calendarDate,
    currency: z.literal("IDR"),
    timeZone: z.literal("Asia/Jakarta"),
    // Profile/backup contract version, independent of the IndexedDB version.
    schemaVersion: z.literal(1),
  }),
};

export type StoreName = keyof typeof entitySchemas;
export type Entity<S extends StoreName> = z.infer<(typeof entitySchemas)[S]>;
