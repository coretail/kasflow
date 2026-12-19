import { expect, test, type Page } from "@playwright/test";

async function setupProfile(page: Page) {
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("1000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
}

async function fillCash(
  page: Page,
  kind: string,
  amount: string,
  title: string,
  category: string,
) {
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption(kind);
  await page.getByLabel("Nominal", { exact: true }).fill(amount);
  await page.getByLabel("Judul", { exact: true }).fill(title);
  await page
    .getByLabel("Kategori", { exact: true })
    .selectOption({ label: category });
}

test("reconciles AC01 and AC02 after creation, correction and deletion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupProfile(page);
  await fillCash(page, "income", "500000", "Gaji sintetis", "Gaji");
  await expect(page.getByLabel("Nominal", { exact: true })).toHaveValue(
    "500.000",
  );
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
  await fillCash(page, "expense", "200000", "Belanja sintetis", "Belanja");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  const total = page.getByRole("region", { name: "Saldo aktual" });
  await expect(total).toContainText("Rp1.300.000");
  await expect(
    page
      .locator(".report-primary > div")
      .filter({ hasText: "Arus kas bersih" }),
  ).toContainText("+Rp300.000");
  const recent = page.getByRole("region", { name: "Transaksi terbaru" });
  await expect(recent).toContainText("+Rp500.000");
  await expect(recent).toContainText("-Rp200.000");

  await fillCash(page, "expense", "100000", "Koreksi sintetis", "Belanja");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(total).toContainText("Rp1.200.000");
  await page.getByRole("link", { name: /Koreksi sintetis/ }).click();
  await page.getByRole("link", { name: "Ubah transaksi" }).click();
  const amount = page.getByLabel("Nominal", { exact: true });
  await expect(amount).toBeFocused();
  await amount.fill("150000");
  await page.getByRole("link", { name: "Kembali", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(amount).toHaveValue("150.000");
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  const correction = page.getByRole("dialog", {
    name: "Konfirmasi perubahan transaksi",
  });
  await expect(correction).toContainText("Rp1.200.000");
  await expect(correction).toContainText("Rp1.150.000");
  await correction.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByRole("region", { name: "Rincian transaksi" }),
  ).toContainText("-Rp150.000");
  await page.getByRole("button", { name: "Hapus transaksi" }).click();
  const removal = page.getByRole("dialog", { name: "Hapus Koreksi sintetis?" });
  await expect(removal.getByRole("button", { name: "Batal" })).toBeFocused();
  await expect(removal).toContainText("Rp1.300.000");
  await removal.getByRole("button", { name: "Hapus transaksi" }).click();
  await expect(page.getByRole("status")).toContainText("Transaksi dihapus.");
  await expect(
    page.getByRole("link", { name: /Koreksi sintetis/ }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(total).toContainText("Rp1.300.000");
});

test("keeps input when a write fails and commits only once after a double click", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (
      ...args: Parameters<typeof original>
    ) {
      if (
        this.name === "transactions" &&
        document.documentElement.dataset.failCash === "yes"
      ) {
        throw new DOMException("Kuota sintetis", "QuotaExceededError");
      }
      return original.apply(this, args);
    };
  });
  await setupProfile(page);
  await fillCash(
    page,
    "expense",
    "2000000",
    "Belanja saat kuota penuh",
    "Belanja",
  );
  await expect(
    page.getByText("Saldo setelah perubahan negatif."),
  ).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.failCash = "yes";
  });
  const save = page.getByRole("button", { name: "Simpan transaksi" });
  await save.click();
  await expect(page.getByRole("alert")).toContainText(
    "Penyimpanan browser penuh",
  );
  await expect(page.getByLabel("Judul", { exact: true })).toHaveValue(
    "Belanja saat kuota penuh",
  );
  await expect(page.getByLabel("Nominal", { exact: true })).toHaveValue(
    "2.000.000",
  );
  await page.evaluate(() => {
    delete document.documentElement.dataset.failCash;
  });
  await save.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("-Rp1.000.000");
  await expect(
    page.getByRole("link", { name: /Belanja saat kuota penuh/ }),
  ).toHaveCount(1);
});

test("renames and archives a category while keeping the historical reference", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByText("Kategori", { exact: true }).click();
  const expenses = page.getByRole("region", { name: "Kategori pengeluaran" });
  await expenses
    .getByRole("button", { name: "Tambah kategori pengeluaran" })
    .click();
  await expenses.getByLabel("Nama kategori baru").fill("Peralatan   Uji");
  await expenses.getByRole("button", { name: "Simpan kategori" }).click();
  await expect(
    expenses.getByText("Peralatan Uji", { exact: true }),
  ).toBeVisible();
  await expect(
    expenses.getByRole("button", { name: "Ubah kategori Biaya admin" }),
  ).toHaveCount(0);
  await fillCash(
    page,
    "expense",
    "10000",
    "Pembelian sintetis",
    "Peralatan Uji",
  );
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
  await page.getByText("Kategori", { exact: true }).click();
  await expenses
    .getByRole("button", { name: "Ubah kategori Peralatan Uji" })
    .click();
  await expenses
    .getByLabel("Nama kategori", { exact: true })
    .fill("Perlengkapan");
  await expenses.getByRole("button", { name: "Simpan kategori" }).click();
  await expenses
    .getByRole("button", { name: "Arsipkan kategori Perlengkapan" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Arsipkan kategori", exact: true })
    .click();
  await expect(expenses.getByText("Perlengkapan · Arsip")).toBeVisible();
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await expect(
    page
      .getByLabel("Kategori", { exact: true })
      .getByRole("option", { name: "Perlengkapan" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await page.getByRole("link", { name: /Pembelian sintetis/ }).click();
  await expect(
    page
      .getByRole("region", { name: "Rincian transaksi" })
      .getByText("Perlengkapan (arsip)"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.getByText("-Rp10.000", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ubah transaksi" })).toHaveCount(
    0,
  );
});
