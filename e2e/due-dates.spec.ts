import { expect, test, type Page } from "@playwright/test";

// 02:00 UTC is 09:00 WIB (Asia/Jakarta) on the same calendar day.
const jan11Morning = new Date("2027-01-11T02:00:00.000Z");
// The single controlled date for every Playwright Clock scenario, derived
// from the simulated instant above rather than the system date.
const controlledToday = jan11Morning.toLocaleDateString("en-CA", {
  timeZone: "Asia/Jakarta",
});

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
  recordedDate: string,
) {
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("paylater");
  await page.getByLabel("Judul", { exact: true }).fill(title);
  await page.getByLabel("Total tagihan").fill(total);
  await page.getByLabel("Tanggal pencatatan").fill(recordedDate);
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
  await createPaylater(
    page,
    "Belanja ponsel",
    "1200000",
    "2027-01-15",
    controlledToday,
  );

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
  await expect(billsList(page)).toBeVisible();
  await billsList(page)
    .getByRole("link", { name: /Belanja ponsel/ })
    .click();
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

  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("debt");
  await page.getByLabel("Status kewajiban").selectOption("existing");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Koperasi");
  await page.getByLabel("Judul", { exact: true }).fill("Utang tanpa tempo");
  await page.getByLabel("Total tagihan").fill("250000");
  await page.getByLabel("Tanggal pencatatan").fill(controlledToday);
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
  await createPaylater(
    page,
    "Belanja tablet",
    "1200000",
    "2027-01-15",
    controlledToday,
  );

  const other = await page.context().newPage();
  await other.clock.install({ time: jan11Morning });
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

  const today = jakartaToday();
  await createPaylater(
    page,
    "Belanja ponsel",
    "1200000",
    addMonthsClamped(today, 1),
    today,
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
  await expect(detail).toContainText("Rp0");
  await expect(
    detail.getByRole("link", { name: /Pembayaran Belanja ponsel/ }),
  ).toHaveCount(2);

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
  await expect(
    detail.getByRole("link", { name: /Pembayaran Belanja ponsel/ }),
  ).toHaveCount(1);

  await page.reload();
  await expect(detail).toContainText("Rp700.000");
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await expect(historyList.getByRole("link")).toHaveCount(4);
  const paymentRow = historyList.getByRole("link", {
    name: /Pembayaran Belanja ponsel/,
  });
  await expect(paymentRow).toContainText("-Rp500.000");
  await expect(paymentRow).not.toContainText("-Rp700.000");
  const expenseRow = historyList.getByRole("link", {
    name: /Belanja bulanan/,
  });
  await expect(expenseRow).toContainText("-Rp500.000");
  await expect(historyList).not.toContainText("-Rp700.000");
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(balanceRegion).toContainText("Rp6.000.000");
});

async function createUndatedExisting(page: Page, title: string, total: string) {
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("debt");
  await page.getByLabel("Status kewajiban").selectOption("existing");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Koperasi");
  await page.getByLabel("Judul", { exact: true }).fill(title);
  await page.getByLabel("Total tagihan").fill(total);
  await page.getByLabel("Tanggal pencatatan").fill(controlledToday);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Tanpa tanggal jatuh tempo (tenor 1 bulan)").check();
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("link", { name: new RegExp(title) }),
  ).toBeVisible();
}

async function createSettledPaylater(page: Page, title: string) {
  await createPaylater(page, title, "1200000", "2027-01-15", controlledToday);
  await page.getByRole("link", { name: new RegExp(title) }).click();
  const detail = page.getByRole("region", { name: "Rincian tagihan" });
  await page.getByRole("link", { name: "Lunasi" }).click();
  await page.getByRole("button", { name: "Tinjau pelunasan" }).click();
  await page
    .getByRole("dialog", { name: "Konfirmasi pelunasan" })
    .getByRole("button", { name: "Lunasi sekarang" })
    .click();
  await expect(detail).toContainText("3/3 lunas");
}

async function openSettledTab(page: Page, title: string) {
  await page.getByRole("link", { name: "Kembali ke Tagihan" }).click();
  await page.getByRole("tab", { name: /Lunas/ }).click();
  const entry = billsList(page).getByRole("link", {
    name: new RegExp(title),
  });
  await expect(entry).toBeVisible();
  return entry;
}

test("creating a bill from the settled tab returns to the active tab", async ({
  page,
}) => {
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  await createSettledPaylater(page, "Lama lunas");
  await openSettledTab(page, "Lama lunas");

  await billsList(page).getByRole("link", { name: "Tambah tagihan" }).click();
  await page.getByLabel("Jenis kewajiban").selectOption("paylater");
  await page.getByLabel("Judul", { exact: true }).fill("Baru aktif");
  await page.getByLabel("Total tagihan").fill("300000");
  await page.getByLabel("Tanggal pencatatan").fill(controlledToday);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Jatuh tempo pertama").fill("2027-02-15");
  const party = page.getByLabel("Pihak / pemberi pinjaman");
  await party.fill("SPayLater");
  await expect(party).toHaveValue("SPayLater");
  await page.getByRole("button", { name: "Simpan tagihan" }).click();

  await expect(page).toHaveURL(/\/tagihan$/);
  await expect(page.getByRole("tab", { name: /Aktif/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tab", { name: /Lunas/ })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await expect(
    billsList(page).getByRole("link", { name: /Baru aktif/ }),
  ).toBeVisible();
});

test("home active-obligations summary opens the active tab after visiting settled", async ({
  page,
}) => {
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  await createSettledPaylater(page, "Lama lunas");
  await openSettledTab(page, "Lama lunas");

  await billsList(page).getByRole("link", { name: "Tambah tagihan" }).click();
  await page.getByLabel("Status kewajiban").selectOption("existing");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Koperasi");
  await page
    .getByLabel("Judul", { exact: true })
    .fill("Utang tanpa tempo aktif");
  await page.getByLabel("Total tagihan").fill("250000");
  await page.getByLabel("Tanggal pencatatan").fill(controlledToday);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Tanpa tanggal jatuh tempo (tenor 1 bulan)").check();
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    billsList(page).getByRole("link", { name: /Utang tanpa tempo aktif/ }),
  ).toBeVisible();

  // Visit the settled tab again, then use the home summary link.
  await page.getByRole("tab", { name: /Lunas/ }).click();
  await expect(
    billsList(page).getByRole("link", { name: /Lama lunas/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  const next = page.getByRole("region", { name: "Tagihan berikutnya" });
  await expect(next).toContainText("Utang tanpa tempo");
  await next.getByRole("link", { name: "Lihat semua tagihan" }).click();

  await expect(page.getByRole("tab", { name: /Aktif/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tab", { name: /Lunas/ })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await expect(
    billsList(page).getByRole("link", { name: /Utang tanpa tempo aktif/ }),
  ).toBeVisible();
  await expect(billsList(page)).not.toContainText("Lama lunas");
});

test("returning from a settled bill detail keeps the settled tab", async ({
  page,
}) => {
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  await createSettledPaylater(page, "Lama lunas");
  const entry = await openSettledTab(page, "Lama lunas");

  await entry.click();
  await expect(
    page.getByRole("region", { name: "Rincian tagihan" }),
  ).toContainText("Lama lunas");
  await page.getByRole("link", { name: "Kembali ke Tagihan" }).click();

  await expect(page.getByRole("tab", { name: /Lunas/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tab", { name: /Aktif/ })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await expect(entry).toBeVisible();
});

test("returning from a bill detail restores list focus and scroll position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  for (const title of [
    "Posisi satu",
    "Posisi dua",
    "Posisi tiga",
    "Posisi empat",
    "Posisi lima",
  ]) {
    await createPaylater(page, title, "1200000", "2027-01-15", controlledToday);
  }

  const list = billsList(page);
  const target = list.getByRole("link", { name: /Posisi lima/ });
  await target.focus();
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(0);

  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("region", { name: "Rincian tagihan" }),
  ).toContainText("Posisi lima");
  await page.getByRole("link", { name: "Kembali ke Tagihan" }).click();

  await expect(page.getByRole("tab", { name: /Aktif/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(target).toBeFocused();
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - y))
    .toBeLessThanOrEqual(30);
});

test("browser Back from a settled detail after creating a bill keeps the settled tab", async ({
  page,
}) => {
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  await createSettledPaylater(page, "Lama lunas");
  const settledEntry = await openSettledTab(page, "Lama lunas");

  await billsList(page).getByRole("link", { name: "Tambah tagihan" }).click();
  await page.getByLabel("Jenis kewajiban").selectOption("paylater");
  await page.getByLabel("Judul", { exact: true }).fill("Baru aktif");
  await page.getByLabel("Total tagihan").fill("300000");
  await page.getByLabel("Tanggal pencatatan").fill(controlledToday);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Jatuh tempo pertama").fill("2027-02-15");
  const party = page.getByLabel("Pihak / pemberi pinjaman");
  await party.fill("SPayLater");
  await expect(party).toHaveValue("SPayLater");
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(page.getByRole("tab", { name: /Aktif/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await page.getByRole("tab", { name: /Lunas/ }).click();
  await settledEntry.click();
  await expect(
    page.getByRole("region", { name: "Rincian tagihan" }),
  ).toContainText("Lama lunas");

  await page.goBack();
  await expect(page).toHaveURL(/\/tagihan$/);
  await expect(page.getByRole("tab", { name: /Lunas/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tab", { name: /Aktif/ })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await expect(settledEntry).toBeVisible();
  await expect(settledEntry).toBeInViewport();
  await expect(settledEntry).toBeFocused();
});

test("creating a highest-priority bill after a bottom detail return lands at the top of the active list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  for (const title of [
    "Posisi satu",
    "Posisi dua",
    "Posisi tiga",
    "Posisi empat",
    "Posisi lima",
    "Posisi enam",
  ]) {
    await createPaylater(page, title, "1200000", "2027-01-15", controlledToday);
  }

  const list = billsList(page);
  const last = list.getByRole("link", { name: /Posisi enam/ });
  await last.focus();
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("region", { name: "Rincian tagihan" }),
  ).toContainText("Posisi enam");
  await page.getByRole("link", { name: "Kembali ke Tagihan" }).click();
  await expect(last).toBeFocused();

  await list.getByRole("link", { name: "Tambah tagihan" }).click();
  await page.getByLabel("Jenis kewajiban").selectOption("paylater");
  await page.getByLabel("Judul", { exact: true }).fill("Paling mendesak");
  await page.getByLabel("Total tagihan").fill("300000");
  await page.getByLabel("Tanggal pencatatan").fill(controlledToday);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Jatuh tempo pertama").fill("2027-01-12");
  const party = page.getByLabel("Pihak / pemberi pinjaman");
  await party.fill("SPayLater");
  await expect(party).toHaveValue("SPayLater");
  await page.getByRole("button", { name: "Simpan tagihan" }).click();

  await expect(page.getByRole("tab", { name: /Aktif/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const newest = list.getByRole("link", { name: /Paling mendesak/ });
  await expect(newest).toBeVisible();
  await expect(newest).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(last).not.toBeFocused();
});

test("home summary from a bottom bill detail opens the active list at the top", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await page.clock.install({ time: jan11Morning });
  await setupProfile(page);
  for (const title of [
    "Tanpa tempo satu",
    "Tanpa tempo dua",
    "Tanpa tempo tiga",
    "Tanpa tempo empat",
    "Tanpa tempo lima",
    "Tanpa tempo enam",
  ]) {
    await createUndatedExisting(page, title, "250000");
  }

  const list = billsList(page);
  const last = list.getByRole("link", { name: /Tanpa tempo enam/ });
  await last.focus();
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("region", { name: "Rincian tagihan" }),
  ).toContainText("Tanpa tempo enam");

  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  const next = page.getByRole("region", { name: "Tagihan berikutnya" });
  await expect(next).toContainText("Utang tanpa tempo");
  await next.getByRole("link", { name: "Lihat semua tagihan" }).click();

  await expect(page.getByRole("tab", { name: /Aktif/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const firstEntry = list.locator("li").first().getByRole("link");
  await expect(firstEntry).toBeVisible();
  await expect(firstEntry).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(last).not.toBeFocused();
});
