import { expect, test, type Page } from "@playwright/test";

async function setupAccounts(page: Page) {
  await page.goto("/mulai");
  await page.getByLabel("Nama rekening").fill("Asal sintetis");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("1000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Tujuan sintetis");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("100000");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("heading", { name: "Tujuan sintetis" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
}

async function assertBalances(page: Page, source: string, destination: string) {
  await page.getByRole("link", { name: "Pengaturan" }).click();
  for (const [name, amount] of [
    ["Asal sintetis", source],
    ["Tujuan sintetis", destination],
  ] as const) {
    const account = page.getByRole("listitem").filter({
      has: page.getByRole("heading", { name, exact: true }),
    });
    await expect(account.getByText(amount, { exact: true })).toBeVisible();
  }
}

test("AC03 transfer posts once, separates the fee, and reconciles both accounts after edit and delete", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupAccounts(page);
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("transfer");
  await page.getByLabel("Nominal", { exact: true }).fill("500000");
  await page.getByLabel("Judul").fill("Pindah dana sintetis");
  await page
    .getByLabel("Rekening asal")
    .selectOption({ label: "Asal sintetis" });
  const target = page.getByLabel("Rekening tujuan");
  await expect(
    target.getByRole("option", { name: "Asal sintetis" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("Pilih rekening tujuan");
  await expect(target).toBeFocused();
  await target.selectOption({ label: "Tujuan sintetis" });
  await page
    .getByLabel("Biaya transfer (opsional)", { exact: true })
    .fill("2500");
  const summary = page.getByRole("definition").filter({ hasText: "Rp502.500" });
  await expect(summary).toBeVisible();
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  const total = page.getByRole("region", { name: "Saldo aktual" });
  await expect(total).toContainText("Rp1.097.500");
  await expect(
    page
      .locator(".report-primary > div")
      .filter({ hasText: "Arus kas bersih" }),
  ).toContainText("-Rp2.500");
  await expect(
    page.getByRole("region", { name: "Transaksi terbaru" }),
  ).toContainText("Pindah dana sintetis");
  await assertBalances(page, "Rp497.500", "Rp600.000");

  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  const transfer = page.getByRole("link", { name: /Pindah dana sintetis/ });
  await expect(transfer).toHaveCount(1);
  await expect(transfer).toContainText("Rp500.000");
  await expect(transfer).toContainText("Biaya");
  await expect(transfer).toContainText("Rp2.500");
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(transfer).not.toContainText(/Rp500\.000|Rp2\.500/);
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await transfer.click();
  const detail = page.getByRole("region", { name: "Rincian transaksi" });
  await expect(detail).toContainText("Rp502.500");
  await detail.getByRole("link", { name: "Ubah transaksi" }).click();
  await expect(page.getByLabel("Jenis transaksi")).toBeDisabled();
  await page.getByLabel("Nominal", { exact: true }).fill("400000");
  await page.getByLabel("Biaya transfer (opsional)", { exact: true }).fill("");
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  const edit = page.getByRole("dialog", {
    name: "Konfirmasi perubahan transaksi",
  });
  await expect(edit).toContainText("Rp497.500");
  await expect(edit).toContainText("Rp500.000");
  await edit.getByRole("button", { name: "Batal" }).click();
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  await edit.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(detail).toContainText("Rp400.000");
  await expect(detail.getByText("Rp0", { exact: true })).toBeVisible();
  await assertBalances(page, "Rp600.000", "Rp500.000");
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(total).toContainText("Rp1.100.000");
  await expect(
    page
      .locator(".report-primary > div")
      .filter({ hasText: "Arus kas bersih" }),
  ).toContainText("Rp0");
  await expect(
    page
      .getByRole("region", { name: "Transaksi terbaru" })
      .getByText("Rp0", { exact: true })
      .first(),
  ).toBeVisible();

  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await transfer.click();
  await detail.getByRole("button", { name: "Hapus transaksi" }).click();
  const remove = page.getByRole("dialog", {
    name: "Hapus Pindah dana sintetis?",
  });
  await expect(remove).toContainText("Rp1.000.000");
  await expect(remove).toContainText("Rp100.000");
  await page.keyboard.press("Escape");
  await expect(detail).toContainText("Rp400.000");
  await detail.getByRole("button", { name: "Hapus transaksi" }).click();
  await remove.getByRole("button", { name: "Hapus transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi dihapus." }),
  ).toBeVisible();
  await expect(transfer).toHaveCount(0);
  await assertBalances(page, "Rp1.000.000", "Rp100.000");
});
