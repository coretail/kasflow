import { expect, test } from "@playwright/test";
import { seedHistory } from "./helpers/history-fixture";

test("combines filters, keeps archived categories searchable, and resets invalid ranges", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedHistory(page);
  const search = page.getByRole("searchbox", { name: "Cari transaksi" });
  await search.fill("pROyEk CeNDaNa");
  expect(new URL(page.url()).search).toBe("");
  await expect(page.getByRole("link", { name: /Honor rapat/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Pindah dana uji/ })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByLabel("Jenis", { exact: true }).selectOption("expense");
  await page
    .getByLabel("Kategori", { exact: true })
    .selectOption({ label: "Kopi arsip (arsip)" });
  await page
    .getByLabel("Rekening", { exact: true })
    .selectOption({ label: "Asal uji" });
  await page.getByLabel("Dari tanggal", { exact: true }).fill("2026-11-03");
  await page.getByLabel("Sampai tanggal", { exact: true }).fill("2026-11-03");
  await expect(
    page.getByRole("button", { name: "Filter (5)", exact: true }),
  ).toBeVisible();
  const expense = page.getByRole("link", { name: /Kopi rapat/ });
  await expect(expense).toBeVisible();
  await expect(page.getByRole("link", { name: /Honor rapat/ })).toHaveCount(0);
  await expense.click();
  const detail = page.getByRole("region", { name: "Rincian transaksi" });
  await expect(detail).toContainText("Kopi arsip (arsip)");
  await expect(expense).toBeVisible(); // Desktop retains the filtered list beside the detail.
  await detail.getByRole("link", { name: "Kembali ke Riwayat" }).click();
  await expect(expense).toBeFocused();
  await expect(search).toHaveValue("pROyEk CeNDaNa");
  await page.getByLabel("Sampai tanggal", { exact: true }).fill("2026-11-02");
  await expect(page.getByRole("alert")).toContainText(
    "Tanggal mulai harus sebelum atau sama dengan tanggal akhir.",
  );
  await expect(expense).toHaveCount(0);
  await page
    .getByRole("button", { name: /Hapus filter Sampai tanggal/ })
    .click();
  await expect(expense).toBeVisible();
  await page.getByRole("button", { name: "Reset filter", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Filter", exact: true }),
  ).toBeVisible();
  await search.fill("tidak ada catatan ini");
  await expect(page.getByText("Tidak ada hasil.")).toBeVisible();
  await page.getByRole("button", { name: "Reset filter", exact: true }).click();
  await page
    .getByLabel("Rekening", { exact: true })
    .selectOption({ label: "Tujuan uji" });
  await expect(page.getByRole("link", { name: /Pindah dana uji/ })).toHaveCount(
    1,
  );
  await expect(expense).toHaveCount(0);
  await page.getByRole("button", { name: "Reset filter", exact: true }).click();
  await search.fill("pihak LAZUARDI");
  const noncash = page.getByRole("link", { name: /Belanja kredit uji/ });
  await expect(noncash).toContainText("Tanpa arus kas");
  await noncash.click();
  await expect(detail).toContainText("Pihak Lazuardi");
  await expect(detail).toContainText("Tanpa arus kas");
});

test("restores the active filters, precise scroll position and row focus on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await seedHistory(page, 28);
  const search = page.getByRole("searchbox", { name: "Cari transaksi" });
  await search.fill("grup gulir");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByLabel("Jenis", { exact: true }).selectOption("expense");
  const target = page.getByRole("link", { name: /Baris gulir 05/ });
  await target.evaluate((element) =>
    element.scrollIntoView({ block: "center" }),
  );
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(400);
  await target.click();
  await expect(
    page.getByRole("region", { name: "Rincian transaksi" }),
  ).toContainText("Baris gulir 05");
  await expect(target).toBeHidden();
  await page.getByRole("link", { name: "Kembali ke Riwayat" }).click();
  await expect(target).toBeFocused();
  await expect(search).toHaveValue("grup gulir");
  await expect(
    page.getByRole("button", { name: "Filter (1)" }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);

  await target.click();
  await page.goBack();
  await expect(target).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
});
