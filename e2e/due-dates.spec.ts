import { expect, test, type Page } from "@playwright/test";

// 02:00 UTC is 09:00 WIB (Asia/Jakarta) on the same calendar day.
const jan11Morning = new Date("2027-01-11T02:00:00.000Z");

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

async function createPaylater(
  page: Page,
  title: string,
  total: string,
  firstDueDate: string,
) {
  const today = jakartaToday();
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("paylater");
  await page.getByLabel("Judul", { exact: true }).fill(title);
  await page.getByLabel("Total tagihan").fill(total);
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("3");
  await page.getByLabel("Jatuh tempo pertama").fill(firstDueDate);
  const party = page.getByLabel("Pihak / pemberi pinjaman");
  await party.fill("SPayLater");
  await expect(party).toHaveValue("SPayLater");
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(page).toHaveURL(/\/tagihan$/);
  await expect(
    page.getByRole("link", { name: new RegExp(title) }),
  ).toBeVisible();
}

function billsList(page: Page) {
  return page.getByRole("region", { name: "Daftar tagihan" });
}

test("AC08: urgency follows Jakarta days through midnight, wake-up, partial payment, settlement and cancellation", async ({
  page,
}) => {
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  await createPaylater(page, "Belanja ponsel", "1200000", "2027-01-15");

  const list = billsList(page);
  await expect(list.getByText("Terjadwal", { exact: true })).toBeVisible();

  // Midnight rollover without reload: due in 3 days becomes "Segera".
  await page.clock.fastForward(24 * 60 * 60 * 1000);
  await expect(list.getByText("Segera", { exact: true })).toBeVisible();

  // Sleeping device wakes on the due day via visibilitychange.
  await page.clock.setSystemTime(new Date("2027-01-15T02:00:00.000Z"));
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(list.getByText("Hari ini", { exact: true })).toBeVisible();

  // Next day via focus: overdue.
  await page.clock.setSystemTime(new Date("2027-01-16T02:00:00.000Z"));
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await expect(list.getByText("Lewat tempo", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: /Belanja ponsel/ }).click();
  const detail = page.getByRole("region", { name: "Rincian tagihan" });
  await expect(detail).toContainText("Belum lunas · Lewat tempo");

  // Partial payment while overdue keeps the warning with the real remainder.
  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await page.getByLabel("Nominal pembayaran").fill("100000");
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(detail).toContainText("Sebagian · Lewat tempo");
  await expect(detail).toContainText("Rp300.000");

  // Settlement removes every warning and moves the contract to Lunas.
  await page.getByRole("link", { name: "Lunasi" }).click();
  await expect(page.getByLabel("Nominal pembayaran")).toHaveValue("1.100.000");
  await page.getByRole("button", { name: "Tinjau pelunasan" }).click();
  await page
    .getByRole("dialog", { name: "Konfirmasi pelunasan" })
    .getByRole("button", { name: "Lunasi sekarang" })
    .click();
  await expect(detail).toContainText("3/3 lunas");
  await page.getByRole("link", { name: "Tagihan", exact: true }).click();
  await expect(billsList(page)).toContainText("Tidak ada tagihan aktif.");
  await page.getByRole("tab", { name: /Lunas/ }).click();
  await expect(
    billsList(page).getByText("Lunas", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Tagihan berikutnya" }),
  ).toContainText("Tidak ada tagihan aktif.");

  // Cancelling the settlement payment brings the warning back.
  await page.getByRole("link", { name: "Tagihan", exact: true }).click();
  await page.getByRole("link", { name: /Belanja ponsel/ }).click();
  await detail
    .getByRole("link", { name: /Pembayaran Belanja ponsel/ })
    .filter({ hasText: "-Rp1.100.000" })
    .click();
  await page.getByRole("button", { name: "Hapus pembayaran" }).click();
  await page
    .getByRole("dialog", { name: /Hapus pembayaran/ })
    .getByRole("button", { name: "Hapus pembayaran" })
    .click();
  await expect(detail).toContainText("Rp1.100.000");
  await page.getByRole("link", { name: "Kembali ke Tagihan" }).click();
  await page.getByRole("tab", { name: /Aktif/ }).click();
  await expect(
    billsList(page).getByText("Lewat tempo", { exact: true }),
  ).toBeVisible();
});

test("shows no-due debt without warnings and masks amounts in privacy mode", async ({
  page,
}) => {
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  const today = jakartaToday();

  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("debt");
  await page.getByLabel("Status kewajiban").selectOption("existing");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Koperasi");
  await page.getByLabel("Judul", { exact: true }).fill("Utang tanpa tempo");
  await page.getByLabel("Total tagihan").fill("250000");
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Tanpa tanggal jatuh tempo (tenor 1 bulan)").check();
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("link", { name: /Utang tanpa tempo/ }),
  ).toBeVisible();

  const list = billsList(page);
  await expect(list.getByText("Tanpa tempo", { exact: true })).toBeVisible();
  await expect(list).toContainText(
    "Tagihan berikut tidak memiliki jadwal jatuh tempo.",
  );

  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  const next = page.getByRole("region", { name: "Tagihan berikutnya" });
  await expect(next).toContainText("Utang tanpa tempo");
  await expect(next).toContainText("Rp250.000");

  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.getByText("Rp250.000", { exact: true })).toHaveCount(0);
});

test("updates another tab after a payment without reload", async ({ page }) => {
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  await createPaylater(page, "Belanja tablet", "1200000", "2027-01-15");

  const other = await page.context().newPage();
  await other.goto("/tagihan");
  await other.getByRole("link", { name: /Belanja tablet/ }).click();
  await page.getByRole("link", { name: /Belanja tablet/ }).click();
  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(
    other.getByRole("region", { name: "Rincian tagihan" }),
  ).toContainText("1/3 lunas");
  await other.close();
});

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
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
}

async function payFromDetail(page: Page, amount: string) {
  const detail = page.getByRole("region", { name: "Rincian tagihan" });
  await page.getByRole("link", { name: "Bayar", exact: true }).click();
  if (amount) {
    await page.getByLabel("Nominal pembayaran").fill(amount);
  }
  await page.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Pembayaran tersimpan." }),
  ).toBeVisible();
  return detail;
}

test("final Phase 3A reconciliation through the UI and its continuation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupProfile(page);
  const balanceRegion = page.getByRole("region", { name: "Saldo aktual" });
  await expect(balanceRegion).toContainText("Rp2.000.000");

  await fillCash(page, "income", "5000000", "Gaji Desember", "Gaji");
  await fillCash(page, "expense", "500000", "Belanja bulanan", "Belanja");
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(balanceRegion).toContainText("Rp6.500.000");

  await createPaylater(
    page,
    "Belanja ponsel",
    "1200000",
    addMonthsClamped(jakartaToday(), 1),
  );
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(balanceRegion).toContainText("Rp6.500.000");
  await expect(balanceRegion).toContainText("Kewajiban aktif");
  await expect(balanceRegion).toContainText("Rp1.200.000");

  await page.getByRole("link", { name: "Tagihan", exact: true }).click();
  await page.getByRole("link", { name: /Belanja ponsel/ }).click();
  const detail = page.getByRole("region", { name: "Rincian tagihan" });
  await payFromDetail(page, "");

  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(balanceRegion).toContainText("Rp6.100.000");
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  const historyList = page.getByRole("region", { name: "Daftar transaksi" });
  await expect(historyList.getByRole("link")).toHaveCount(4);
  await expect(historyList).toContainText("+Rp5.000.000");
  await expect(historyList).toContainText("-Rp500.000");
  await expect(historyList).toContainText("-Rp400.000");
  await expect(historyList).toContainText("Tanpa arus kas");

  // Continuation: edit the payment, delete it, pay across installments,
  // settle, cancel the settlement, then reload.
  await page.getByRole("link", { name: "Tagihan", exact: true }).click();
  await expect(billsList(page)).toContainText("Belanja ponsel");
  await page.getByRole("link", { name: /Belanja ponsel/ }).click();
  await detail
    .getByRole("link", { name: /Pembayaran Belanja ponsel/ })
    .filter({ hasText: "-Rp400.000" })
    .click();
  await page.getByRole("link", { name: "Ubah pembayaran" }).click();
  await page.getByLabel("Nominal pembayaran").fill("350000");
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  await page
    .getByRole("dialog", { name: "Konfirmasi perubahan pembayaran" })
    .getByRole("button", { name: "Simpan perubahan" })
    .click();
  await expect(
    page.getByRole("region", { name: "Rincian pembayaran" }),
  ).toContainText("-Rp350.000");
  await page.getByRole("link", { name: "Kembali ke detail tagihan" }).click();
  await expect(detail).toContainText("Rp850.000");
  await expect(detail).toContainText("0/3 lunas");

  await detail.getByRole("link", { name: /Pembayaran Belanja ponsel/ }).click();
  await page.getByRole("button", { name: "Hapus pembayaran" }).click();
  await page
    .getByRole("dialog", { name: /Hapus pembayaran/ })
    .getByRole("button", { name: "Hapus pembayaran" })
    .click();
  await expect(detail).toContainText("Rp1.200.000");
  await expect(detail).toContainText("0/3 lunas");

  await payFromDetail(page, "500000");
  await expect(detail).toContainText("1/3 lunas");
  await expect(detail).toContainText("Rp700.000");
  await expect(detail).toContainText("Sebagian");

  await page.getByRole("link", { name: "Lunasi" }).click();
  await page.getByRole("button", { name: "Tinjau pelunasan" }).click();
  await page
    .getByRole("dialog", { name: "Konfirmasi pelunasan" })
    .getByRole("button", { name: "Lunasi sekarang" })
    .click();
  await expect(detail).toContainText("3/3 lunas");
  await expect(detail).toContainText("Lunas");

  await detail
    .getByRole("link", { name: /Pembayaran Belanja ponsel/ })
    .filter({ hasText: "-Rp700.000" })
    .click();
  await page.getByRole("button", { name: "Hapus pembayaran" }).click();
  await page
    .getByRole("dialog", { name: /Hapus pembayaran/ })
    .getByRole("button", { name: "Hapus pembayaran" })
    .click();
  await expect(detail).toContainText("Rp700.000");
  await expect(detail).toContainText("1/3 lunas");

  await page.reload();
  await expect(detail).toContainText("Rp700.000");
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(balanceRegion).toContainText("Rp6.000.000");
});
