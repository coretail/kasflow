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

const standardPurchases = [
  ["ANTAM", "2", "1500000"],
  ["ANTAM", "3", "2000000"],
] as const;

const antamOnlyPrices = priceFile.prices.filter(
  (price) => price.brand !== "UBS",
);

async function servePrices(
  page: Page,
  prices: (typeof priceFile)["prices"] = priceFile.prices,
) {
  await page.unroute("**/gold-prices.json");
  await page.route("**/gold-prices.json", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...priceFile, prices }),
    }),
  );
}

async function openGoldPage(
  page: Page,
  purchases: readonly (readonly [string, string, string])[] = standardPurchases,
  prices: (typeof priceFile)["prices"] = priceFile.prices,
) {
  await page.clock.install({ time: instant });
  await servePrices(page, prices);
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("20000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();

  for (const [brand, weight, price] of purchases) {
    await page.getByRole("link", { name: "Beli emas", exact: true }).click();
    if (brand !== "ANTAM") {
      await page.getByLabel("Merek", { exact: true }).selectOption(brand);
    }
    await page.getByLabel("Berat (gram)").fill(weight);
    await page.getByLabel("Harga saat transaksi (Rp/gram)").fill(price);
    await page.getByRole("button", { name: "Simpan pembelian" }).click();
    await expect(page).toHaveURL(/\/emas$/);
  }
}

async function openValuationPage(page: Page) {
  await openGoldPage(page);
  await expect(
    page.getByRole("region", { name: "Kepemilikan emas" }),
  ).toContainText("Rp11.020.000");
}

async function transactions(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("kasflow");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const req = db
      .transaction("transactions")
      .objectStore("transactions")
      .getAll();
    const rows = await new Promise<unknown[]>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows;
  });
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

test("AC20: sale realizes Rp300.000 and a lower buyback shows a Rp400.000 loss without cash changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openValuationPage(page);
  const holdings = page.getByRole("region", { name: "Kepemilikan emas" });

  await page.getByRole("link", { name: "Jual emas", exact: true }).click();
  await page.getByLabel("Berat (gram)").fill("1");
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2100000");
  await page.getByRole("button", { name: "Simpan penjualan" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  await expect(holdings).toContainText("4,0000 g");
  await expect(holdings).toContainText("Rp7.200.000");
  await expect(holdings).toContainText("+Rp300.000");

  const before = await transactions(page);
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  const saldo = page.getByRole("region", { name: "Saldo aktual" });
  await expect(saldo).toContainText("Rp13.100.000");
  await page.getByRole("link", { name: "Lihat emas" }).first().click();
  await expect(holdings).toContainText("Rp8.816.000");

  await servePrices(
    page,
    priceFile.prices.map((price) =>
      price.brand === "ANTAM" && price.publishedDate === "2026-12-18"
        ? { ...price, sellPerGram: 2_000_000, buybackPerGram: 1_700_000 }
        : price,
    ),
  );
  await page.getByRole("button", { name: "Perbarui" }).click();
  await expect(
    page.getByRole("region", { name: "Harga acuan per gram" }),
  ).toContainText("Rp1.700.000");
  await expect(holdings).toContainText("-Rp400.000");
  await expect(holdings).toContainText("(-5,56%)");
  expect(await transactions(page)).toEqual(before);

  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(saldo).toContainText("Rp13.100.000");
});

test("AC22: manual price completes partial coverage and an automatic same-date price replaces it", async ({
  page,
}) => {
  await openGoldPage(
    page,
    [
      ["ANTAM", "1", "2000000"],
      ["UBS", "1", "2000000"],
    ],
    antamOnlyPrices,
  );
  const holdings = page.getByRole("region", { name: "Kepemilikan emas" });
  const manual = page.getByRole("region", { name: "Harga acuan manual" });
  await expect(holdings).toContainText("1 dari 2 merek tercakup");
  await expect(holdings).toContainText("Belum tercakup: UBS.");
  await expect(holdings).toContainText("Rp2.204.000");
  const before = await transactions(page);

  await page.getByRole("button", { name: "Isi harga manual" }).click();
  await expect(page.getByLabel("Merek", { exact: true })).toHaveValue("UBS");
  await page.getByLabel("Buyback (Rp/gram)").fill("2100000");
  await page.getByRole("button", { name: "Simpan harga manual" }).click();
  await expect(
    manual.getByText("Harga manual tersimpan.", { exact: true }),
  ).toBeVisible();
  await expect(holdings).toContainText("2 dari 2 merek tercakup");
  await expect(holdings).toContainText("Rp4.304.000");
  await expect(holdings).toContainText("Rp2.100.000");
  await expect(
    manual.getByText("Acuan aktif: Manual", { exact: true }),
  ).toBeVisible();

  await servePrices(page);
  await page.getByRole("button", { name: "Perbarui" }).click();
  const pricePanel = page.getByRole("region", {
    name: "Harga acuan per gram",
  });
  await page.getByLabel("Merek harga acuan").selectOption("UBS");
  await expect(pricePanel).toContainText("Rp2.150.000");
  await expect(pricePanel).toContainText("Otomatis");
  await expect(holdings).toContainText("Rp4.354.000");
  await expect(
    manual.getByText("Harga otomatis menang pada tanggal yang sama.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(await transactions(page)).toEqual(before);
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
    const chart = page.getByRole("region", { name: "Grafik harga 30 hari" });
    await chart.getByRole("button", { name: "Lihat tabel" }).click();
    await expect(chart.getByRole("table")).toContainText("Rp2.204.000");
    expect(
      await chart
        .locator(".gold-price-table td .nominal")
        .first()
        .evaluate((element) => getComputedStyle(element).whiteSpace),
    ).toBe("nowrap");
    expect(
      await chart
        .locator(".gold-price-table-wrap")
        .evaluate((element) => getComputedStyle(element).overflowX),
    ).toBe("auto");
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
