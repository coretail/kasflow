import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-18T03:00:00.000Z");

const priceFile = {
  schemaVersion: 1,
  generatedAt: "2026-12-18T02:30:00.000Z",
  prices: [
    {
      brand: "ANTAM",
      source: "Fixture sintetis",
      publishedDate: "2026-11-20",
      sellPerGram: 2_450_000,
      buybackPerGram: 2_150_000,
      fetchedAt: "2026-11-20T03:00:00.000Z",
    },
    {
      brand: "ANTAM",
      source: "Fixture sintetis",
      publishedDate: "2026-12-14",
      sellPerGram: 2_533_000,
      buybackPerGram: 2_191_000,
      fetchedAt: "2026-12-14T03:00:00.000Z",
    },
    {
      brand: "ANTAM",
      source: "Fixture sintetis",
      publishedDate: "2026-12-18",
      sellPerGram: 2_504_000,
      buybackPerGram: 2_204_000,
      fetchedAt: "2026-12-18T02:00:00.000Z",
    },
    {
      brand: "UBS",
      source: "Fixture sintetis",
      publishedDate: "2026-12-18",
      sellPerGram: 2_450_000,
      buybackPerGram: 2_150_000,
      fetchedAt: "2026-12-18T02:00:00.000Z",
    },
  ],
};

async function openValuationPage(page: Page) {
  await page.clock.install({ time: instant });
  await page.route("**/gold-prices.json", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(priceFile),
    }),
  );
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("20000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();

  for (const [weight, price] of [
    ["2", "1500000"],
    ["3", "2000000"],
  ]) {
    await page.getByRole("link", { name: "Beli emas", exact: true }).click();
    await page.getByLabel("Berat (gram)").fill(weight);
    await page.getByLabel("Harga saat transaksi (Rp/gram)").fill(price);
    await page.getByRole("button", { name: "Simpan pembelian" }).click();
    await expect(page).toHaveURL(/\/emas$/);
  }
  await expect(
    page.getByRole("region", { name: "Kepemilikan emas" }),
  ).toContainText("Rp11.020.000");
}

test("AC19–AC20: shows the buyback estimate, accessible chart and offline status", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openValuationPage(page);

  const holdings = page.getByRole("region", { name: "Kepemilikan emas" });
  await expect(holdings).toContainText("5,0000 g");
  await expect(holdings).toContainText("Rp9.000.000");
  await expect(holdings).toContainText("Rp1.800.000");
  await expect(holdings).toContainText("+Rp2.020.000");
  await expect(holdings).toContainText("(22,44%)");
  await expect(
    page.getByRole("region", { name: "Harga acuan per gram" }),
  ).toContainText("Rp2.204.000");

  const chart = page.getByRole("region", { name: "Grafik harga 30 hari" });
  await expect(chart).toContainText("Grafik harga 30 hari");
  const tableButton = chart.getByRole("button", { name: "Lihat tabel" });
  await tableButton.focus();
  await page.keyboard.press("Enter");
  await expect(chart.getByRole("table")).toContainText("18 Desember 2026");
  await expect(chart.getByRole("table")).toContainText("Rp2.204.000");
  await expect(chart.getByRole("table")).toContainText("—");
  await expect(chart.locator("circle.gold-chart-dot")).toHaveCount(6);
  await expect(chart.locator("circle.gold-chart-dot").first()).toBeVisible();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Perbarui" }).click();
  await expect(
    page.getByText("Offline. Menampilkan harga tersimpan."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(
    chart.getByText("Grafik dan tabel harga disembunyikan dalam mode privat."),
  ).toBeVisible();
  await expect(holdings).not.toContainText("Rp11.020.000");
  await expect(holdings).toContainText("Hasil investasi disembunyikan");
  await expect(holdings).not.toContainText("+Rp");
  await expect(holdings).not.toContainText("-Rp");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("keeps the valuation and chart inside 320px and 1440px viewports", async ({
  page,
}) => {
  await openValuationPage(page);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await expect(
      page.getByRole("region", { name: "Grafik harga 30 hari" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Kepemilikan emas" }),
    ).toContainText("Rp11.020.000");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
});

test("captures gold valuation screenshots", async ({ browser }) => {
  test.skip(
    process.env.KASFLOW_CAPTURE_VALUATION_REVIEW !== "1",
    "Screenshot review is captured explicitly",
  );
  const screenshotDir = "docs/review/gold-valuation";
  await mkdir(screenshotDir, { recursive: true });

  for (const [name, viewport] of [
    ["valuation-desktop.png", { width: 1440, height: 900 }],
    ["valuation-phone.png", { width: 390, height: 844 }],
  ] as const) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await openValuationPage(page);
    await page.getByRole("button", { name: "Lihat tabel" }).click();
    await page.screenshot({
      path: `${screenshotDir}/${name}`,
      fullPage: true,
    });
    await context.close();
  }
});
