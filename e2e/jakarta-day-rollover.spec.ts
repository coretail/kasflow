import { expect, test, type Page } from "@playwright/test";

// 16:58 UTC is 23:58 WIB on 31 December 2026.
const beforeMidnight = new Date("2026-12-31T16:58:00.000Z");

async function openDecemberProfile(page: Page) {
  await page.clock.install({ time: beforeMidnight });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("1000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
}

async function recordDecemberIncome(page: Page) {
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("income");
  await page.getByLabel("Nominal", { exact: true }).fill("500000");
  await page.getByLabel("Judul", { exact: true }).fill("Gaji akhir tahun");
  await page
    .getByLabel("Kategori", { exact: true })
    .selectOption({ label: "Gaji" });
  await expect(page.getByLabel("Tanggal")).toHaveValue("2026-12-31");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Transaksi terbaru" }),
  ).toContainText("+Rp500.000");
}

test("switches the monthly report to January at Jakarta midnight without a reload", async ({
  page,
}) => {
  await openDecemberProfile(page);
  await recordDecemberIncome(page);

  // Leave a fresh form open across midnight: its chosen date stays put,
  // but the allowed maximum rolls over to the new Jakarta day.
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  const date = page.getByLabel("Tanggal");
  await expect(date).toHaveValue("2026-12-31");
  await page.clock.fastForward(3 * 60 * 1000); // 00:01 WIB on 1 Jan 2027
  await expect(date).toHaveValue("2026-12-31");
  await expect(date).toHaveAttribute("max", "2027-01-01");
  await page.getByRole("link", { name: "Kembali", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Beranda", level: 1 }),
  ).toBeVisible();

  const report = page.getByRole("region", { name: "Laporan" });
  await expect(report).toContainText("Januari 2027");
  await expect(
    page
      .locator(".report-primary > div")
      .filter({ hasText: "Arus kas bersih" }),
  ).toContainText("Rp0");
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.500.000");
});

test("uses the new Jakarta date when the app becomes visible again after midnight", async ({
  page,
}) => {
  await openDecemberProfile(page);
  await recordDecemberIncome(page);

  // Jump the clock past midnight without firing timers (sleeping device or
  // throttled background tab), then run the wake-up path the browser sends.
  await page.clock.setSystemTime(new Date("2026-12-31T17:01:00.000Z"));
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const report = page.getByRole("region", { name: "Laporan" });
  await expect(report).toContainText("Januari 2027");
  await expect(
    page
      .locator(".report-primary > div")
      .filter({ hasText: "Arus kas bersih" }),
  ).toContainText("Rp0");

  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("pageshow"));
  });
  await expect(report).toContainText("Januari 2027");
  await expect(
    page
      .locator(".report-primary > div")
      .filter({ hasText: "Arus kas bersih" }),
  ).toContainText("Rp0");
});
