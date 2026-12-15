import { expect, test, type Page } from "@playwright/test";

async function setupProfile(page: Page, openingBalance = "1000000") {
  await page.goto("/mulai");
  await page
    .getByLabel("Saldo awal (Rp)", { exact: true })
    .fill(openingBalance);
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
}

async function openExpenseForm(page: Page) {
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Judul", { exact: true }).fill("Belanja uji nominal");
  await page.getByLabel("Kategori", { exact: true }).selectOption({
    label: "Belanja",
  });
  return page.getByLabel("Nominal", { exact: true });
}

test("preserves a fraction typed digit by digit and refuses to save it", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.pressSequentially("12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await expect(page.getByLabel("Judul", { exact: true })).toHaveValue(
    "Belanja uji nominal",
  );
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Buang perubahan?" })
    .getByRole("button", { name: "Buang perubahan" })
    .click();
  await expect(page.getByText("Belum ada transaksi.")).toBeVisible();
});

test("preserves a pasted fraction, then accepts grouped digits typed or filled", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");

  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");

  await page.getByRole("link", { name: "Tambah catatan" }).click();
  const typed = page.getByLabel("Nominal", { exact: true });
  await typed.pressSequentially("12500");
  await expect(typed).toHaveValue("12.500");
});

test("rejects a fractional transfer fee typed by digit but accepts a zero fee", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Tujuan sintetis");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("transfer");
  await page.getByLabel("Nominal", { exact: true }).fill("500000");
  await page.getByLabel("Judul").fill("Transfer uji nominal");
  await page
    .getByLabel("Rekening tujuan")
    .selectOption({ label: "Tujuan sintetis" });
  const fee = page.getByLabel("Biaya transfer (opsional)", { exact: true });
  await fee.pressSequentially("12.50");
  await expect(fee).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("biaya Rupiah");
  await expect(fee).toHaveValue("12.50");
  await fee.fill("0");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
});

test("preserves a fractional opening balance while accepting a negative one", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Dompet uji");
  const amount = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await amount.fill("");
  await amount.pressSequentially("12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await expect(amount).toBeFocused();
  await amount.fill("-12500");
  await expect(
    page.getByText("Saldo awal negatif. Anda tetap bisa menyimpan."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
});
