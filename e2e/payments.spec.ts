import { expect, test, type Page } from "@playwright/test";

function jakartaToday(): string {
  return new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Jakarta",
  });
}

function addMonthsClamped(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const targetMonth = (month ?? 1) - 1 + months;
  const targetYear = (year ?? 2026) + Math.floor(targetMonth / 12);
  const monthIndex = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, monthIndex + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(day ?? 1, lastDay);
  return `${targetYear}-${String(monthIndex + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

async function setupProfile(page: Page, openingBalance = "2000000") {
  await page.goto("/mulai");
  await page
    .getByLabel("Saldo awal (Rp)", { exact: true })
    .fill(openingBalance);
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toBeVisible();
}

async function createPaylater(page: Page, title: string, total: string) {
  const today = jakartaToday();
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("paylater");
  await expect(page.getByLabel("Jenis kewajiban")).toHaveValue("paylater");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("SPayLater");
  await page.getByLabel("Judul", { exact: true }).fill(title);
  await page.getByLabel("Total tagihan").fill(total);
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("3");
  await page.getByLabel("Jatuh tempo pertama").fill(addMonthsClamped(today, 1));
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("link", { name: new RegExp(title) }),
  ).toBeVisible();
}

test("AC05 and AC06 through the UI: pay, span installments, delete, settle", async ({
  page,
}) => {
  await setupProfile(page);
  await createPaylater(page, "Belanja ponsel", "1200000");

  await page.getByRole("link", { name: /Belanja ponsel/ }).click();
  const detail = page.getByRole("region", { name: "Rincian tagihan" });
  await expect(detail).toContainText("Rp1.200.000");

  // AC05: default amount is the oldest unsettled installment.
  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("400.000");
  await expect(page.getByText("Sisa setelah pembayaran")).toBeVisible();
  await expect(page.getByText("1/3 lunas")).toBeVisible();
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Pembayaran tersimpan." }),
  ).toBeVisible();
  await expect(detail).toContainText("1/3 lunas");
  await expect(detail).toContainText("Rp800.000");

  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.getByText("Rp800.000", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();

  // AC06: pay across installments two and three.
  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await page.getByLabel("Nominal pembayaran").fill("500000");
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(detail).toContainText("2/3 lunas");
  await expect(detail).toContainText("Rp300.000");
  await expect(detail).toContainText("Sebagian");

  // Delete the 500000 payment from its source detail.
  await detail
    .getByRole("link", { name: /Pembayaran Belanja ponsel/ })
    .filter({ hasText: "-Rp500.000" })
    .click();
  await expect(
    page.getByRole("region", { name: "Rincian pembayaran" }),
  ).toContainText("-Rp500.000");
  await page.getByRole("button", { name: "Hapus pembayaran" }).click();
  const removal = page.getByRole("dialog", { name: /Hapus pembayaran/ });
  await expect(removal).toContainText("naik Rp500.000");
  await removal.getByRole("button", { name: "Hapus pembayaran" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Pembayaran dihapus." }),
  ).toBeVisible();
  await expect(detail).toContainText("1/3 lunas");
  await expect(detail).toContainText("Rp800.000");

  // Settle the remainder.
  await page.getByRole("link", { name: "Lunasi" }).click();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("800.000");
  await page.getByRole("button", { name: "Tinjau pelunasan" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Konfirmasi pelunasan",
  });
  await expect(confirmation).toContainText("3/3 lunas");
  await confirmation.getByRole("button", { name: "Lunasi sekarang" }).click();
  await expect(detail).toContainText("3/3 lunas");
  await expect(detail).toContainText("Lunas");
  await expect(
    page.getByRole("link", { name: "Bayar", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Lunasi" })).toHaveCount(0);

  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp800.000");

  // History shows repayment events linked to the payment source.
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await page
    .getByPlaceholder("Cari judul, catatan, atau pihak")
    .fill("SPayLater");
  await expect(
    page.getByRole("link", { name: /Pembayaran Belanja ponsel/ }).first(),
  ).toContainText("Pembayaran tagihan");
  await page
    .getByRole("link", { name: /Pembayaran Belanja ponsel/ })
    .first()
    .click();
  await expect(
    page.getByRole("link", { name: "Lihat pembayaran" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Lihat pembayaran" }).click();
  await expect(
    page.getByRole("region", { name: "Rincian pembayaran" }),
  ).toContainText("Belanja ponsel");
});

test("rejects overpayment on its field and edits a payment amount", async ({
  page,
}) => {
  await setupProfile(page, "1000000");
  await createPaylater(page, "Belanja laptop", "300000");
  await page.getByRole("link", { name: /Belanja laptop/ }).click();
  const detail = page.getByRole("region", { name: "Rincian tagihan" });

  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await page.getByLabel("Nominal pembayaran").fill("200000");
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(detail).toContainText("Rp100.000");

  // Wait until the form unmounts before navigating back to pay again.
  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await page.getByLabel("Nominal pembayaran").fill("200000");
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "melebihi sisa kewajiban",
  );
  await expect(page.getByLabel("Nominal pembayaran")).toBeFocused();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("200.000");

  await page.getByRole("link", { name: "Kembali", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Buang perubahan" }).click();

  await detail.getByRole("link", { name: /Pembayaran Belanja laptop/ }).click();
  await page.getByRole("link", { name: "Ubah pembayaran" }).click();
  await page.getByLabel("Nominal pembayaran").fill("150000");
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Konfirmasi perubahan pembayaran",
  });
  await confirmation.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByRole("region", { name: "Rincian pembayaran" }),
  ).toContainText("-Rp150.000");
});

test("rejects a stale two-tab payment edit instead of overwriting the newer amount", async ({
  page,
  context,
}) => {
  await setupProfile(page);
  await createPaylater(page, "Belanja ponsel", "1200000");
  await page.getByRole("link", { name: /Belanja ponsel/ }).click();
  const detail = page.getByRole("region", { name: "Rincian tagihan" });

  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("400.000");
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(detail).toContainText("1/3 lunas");

  await detail.getByRole("link", { name: /Pembayaran Belanja ponsel/ }).click();
  await page.getByRole("link", { name: "Ubah pembayaran" }).click();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("400.000");
  const editUrl = page.url();

  // Second tab raises the payment to Rp500.000 and saves.
  const other = await context.newPage();
  await other.goto(editUrl);
  await expect(other.getByLabel("Nominal pembayaran")).toHaveValue("400.000");
  await other.getByLabel("Nominal pembayaran").fill("500000");
  await other.getByRole("button", { name: "Tinjau perubahan" }).click();
  const otherConfirmation = other.getByRole("dialog", {
    name: "Konfirmasi perubahan pembayaran",
  });
  await otherConfirmation
    .getByRole("button", { name: "Simpan perubahan" })
    .click();
  const otherPaymentDetail = other.getByRole("region", {
    name: "Rincian pembayaran",
  });
  await expect(otherPaymentDetail).toContainText("-Rp500.000");
  await expect(otherPaymentDetail).toContainText("Rp700.000");

  // First tab's live preview now shows the Rp1.500.000 balance before its
  // stale Rp400.000 payment, so it has seen the second tab's revision.
  await expect(
    page.getByText("Rp1.500.000", { exact: true }).first(),
  ).toBeVisible();

  // First tab changes only the notes on its stale draft and confirms.
  await page.getByText("Catatan opsional").click();
  await page.getByLabel("Catatan", { exact: true }).fill("Catatan lama");
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Konfirmasi perubahan pembayaran",
  });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Simpan perubahan" }).click();

  await expect(page.getByRole("alert")).toContainText(
    "Data sudah berubah. Muat ulang sebelum menyimpan kembali.",
  );
  await expect(
    page.getByRole("button", { name: "Muat ulang pembayaran" }),
  ).toBeVisible();
  await expect(page.getByLabel("Catatan", { exact: true })).toHaveValue(
    "Catatan lama",
  );
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("400.000");

  // The newer payment, its balance, remaining amount, and allocation stay.
  await expect(otherPaymentDetail).toContainText("-Rp500.000");
  await expect(otherPaymentDetail).toContainText("Rp700.000");
  await expect(otherPaymentDetail).toContainText("Cicilan ke-1");
  await expect(otherPaymentDetail).toContainText("Cicilan ke-2");
  await other.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    other.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.500.000");
  await other.close();
});

test("locks the settlement amount to the full remaining and settles it, while Bayar stays editable", async ({
  page,
}) => {
  await setupProfile(page);
  await createPaylater(page, "Belanja ponsel", "1200000");
  await page.getByRole("link", { name: /Belanja ponsel/ }).click();
  const detail = page.getByRole("region", { name: "Rincian tagihan" });

  // Partial payment through Bayar remains editable.
  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await expect(page.getByLabel("Nominal pembayaran")).toBeEnabled();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("400.000");
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(detail).toContainText("1/3 lunas");
  await expect(detail).toContainText("Rp800.000");

  // Settlement locks the amount to the whole remaining balance.
  await page.getByRole("link", { name: "Lunasi" }).click();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("800.000");
  await expect(page.getByLabel("Nominal pembayaran")).toBeDisabled();
  await page.getByRole("button", { name: "Tinjau pelunasan" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Konfirmasi pelunasan",
  });
  await expect(confirmation).toContainText("3/3 lunas");
  await confirmation.getByRole("button", { name: "Lunasi sekarang" }).click();
  await expect(detail).toContainText("3/3 lunas");
  await expect(detail).toContainText("Lunas");
  await expect(page.getByRole("link", { name: "Lunasi" })).toHaveCount(0);

  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp800.000");
});

test("rejects a stale settlement confirmation after another tab changes the remaining", async ({
  page,
  context,
}) => {
  await setupProfile(page);
  await createPaylater(page, "Belanja ponsel", "1200000");
  await page.getByRole("link", { name: /Belanja ponsel/ }).click();
  const detail = page.getByRole("region", { name: "Rincian tagihan" });

  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(detail).toContainText("Rp800.000");

  // First tab opens settlement for Rp800.000 and reaches its confirmation.
  await page.getByRole("link", { name: "Lunasi" }).click();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("800.000");
  await expect(page.getByLabel("Nominal pembayaran")).toBeDisabled();
  await page.getByRole("button", { name: "Tinjau pelunasan" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Konfirmasi pelunasan",
  });
  await expect(confirmation).toContainText("3/3 lunas");

  // Second tab deletes that payment, restoring the remaining to Rp1.200.000.
  const other = await context.newPage();
  await other.goto("/tagihan");
  await other.getByRole("link", { name: /Belanja ponsel/ }).click();
  const otherDetail = other.getByRole("region", { name: "Rincian tagihan" });
  await otherDetail
    .getByRole("link", { name: /Pembayaran Belanja ponsel/ })
    .click();
  await other.getByRole("button", { name: "Hapus pembayaran" }).click();
  const removal = other.getByRole("dialog", { name: /Hapus pembayaran/ });
  await removal.getByRole("button", { name: "Hapus pembayaran" }).click();
  await expect(
    other.getByRole("status").filter({ hasText: "Pembayaran dihapus." }),
  ).toBeVisible();
  await expect(otherDetail).toContainText("Rp1.200.000");

  // The first tab's old confirmation must not settle only Rp800.000 of the
  // now-restored Rp1.200.000 remaining.
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Lunasi sekarang" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Sisa tagihan berubah sejak pratinjau. Tinjau kembali sebelum membayar.",
  );
  // The locked amount reloads to the latest remaining and the old
  // confirmation is cancelled, so settling needs a fresh review.
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("1.200.000");
  await expect(page.getByLabel("Nominal pembayaran")).toBeDisabled();
  await expect(confirmation).toHaveCount(0);
  await expect(otherDetail).toContainText("Rp1.200.000");
  await other.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    other.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp2.000.000");

  // Review the refreshed amount again and settle the full Rp1.200.000.
  await page.getByRole("button", { name: "Tinjau pelunasan" }).click();
  await expect(confirmation).toContainText("3/3 lunas");
  await confirmation.getByRole("button", { name: "Lunasi sekarang" }).click();
  await expect(detail).toContainText("3/3 lunas");
  await expect(detail).toContainText("Lunas");
  await expect(detail).toContainText("Rp0");
  await expect(
    detail.getByRole("link", { name: /Pembayaran Belanja ponsel/ }),
  ).toHaveCount(1);
  await expect(
    detail.getByRole("link", { name: /Pembayaran Belanja ponsel/ }),
  ).toContainText("-Rp1.200.000");
  // No duplicate transaction was charged in either tab.
  await expect(
    other.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp800.000");
  await other.close();
});
