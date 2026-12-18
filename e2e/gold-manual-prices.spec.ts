import { mkdir } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function setup(page: Page) {
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)").fill("5000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();
}

async function createOpening(page: Page, brand: string, weight: string) {
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  const editor = page.getByRole("region", { name: "Catat saldo awal" });
  if (["ANTAM", "UBS", "Galeri 24"].includes(brand)) {
    await editor.getByLabel("Merek", { exact: true }).selectOption(brand);
  } else {
    await editor.getByLabel("Merek", { exact: true }).selectOption("Lainnya");
    await editor.getByLabel("Nama merek").fill(brand);
  }
  await editor.getByLabel("Berat (gram)").fill(weight);
  await editor.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Saldo awal emas tersimpan",
  );
}

async function readStores(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("kasflow");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(
      [
        "goldOpenings",
        "goldManualPrices",
        "transactions",
        "accounts",
        "goldPriceCache",
      ],
      "readonly",
    );
    const all = (name: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const [openings, manualPrices, transactions, accounts, cache] =
      await Promise.all([
        all("goldOpenings"),
        all("goldManualPrices"),
        all("transactions"),
        all("accounts"),
        all("goldPriceCache"),
      ]);
    db.close();
    return { openings, manualPrices, transactions, accounts, cache };
  });
}

function manualPanel(page: Page) {
  return page.getByRole("region", { name: "Harga acuan manual" });
}

function manualEditor(page: Page, name = "Isi harga manual") {
  return page.getByRole("region", { name });
}

test("fills, edits, masks, persists, and deletes a custom-brand manual price offline without changing private gold or cash", async ({
  page,
  context,
}) => {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await createOpening(page, "Logam Nusantara", "0,5");
  const before = await readStores(page);
  await context.setOffline(true);

  await page.getByRole("button", { name: "Isi harga manual" }).click();
  const editor = manualEditor(page);
  await editor
    .getByLabel("Merek", { exact: true })
    .selectOption("Logam Nusantara");
  await editor.getByLabel("Buyback (Rp/gram)").fill("2150000");
  await expect(editor.getByLabel("Buyback (Rp/gram)")).toHaveValue("2.150.000");
  await expect(editor.getByLabel("Tanggal acuan")).toHaveValue("2026-12-16");
  await editor.getByRole("button", { name: "Simpan harga manual" }).click();
  await expect(manualPanel(page).getByRole("status")).toContainText(
    "Harga manual tersimpan.",
  );
  const row = page.locator(".account-preview", {
    has: page.getByRole("heading", { name: "Harga Logam Nusantara" }),
  });
  await expect(row).toContainText("Manual");
  await expect(row).toContainText("Sumber Manual");
  await expect(row).toContainText("16 Desember 2026");
  await expect(row).toContainText("Acuan aktif: Manual");
  await expect(row).toContainText("Rp2.150.000");

  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.locator("main")).not.toContainText("2.150.000");
  await expect(
    page.getByRole("button", { name: /Ubah harga manual/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();

  await page
    .getByRole("button", { name: /Ubah harga manual Logam Nusantara/ })
    .click();
  const edit = manualEditor(page, "Ubah harga manual Logam Nusantara");
  await edit.getByLabel("Buyback (Rp/gram)").fill("2200000");
  await edit.getByLabel("Tanggal acuan").fill("2026-12-15");
  await edit.getByRole("button", { name: "Simpan perubahan harga" }).click();
  await expect(manualPanel(page).getByRole("status")).toContainText(
    "Harga manual tersimpan.",
  );
  await expect(row).toContainText("Rp2.200.000");
  await expect(row).toContainText("15 Desember 2026");
  const afterEdit = await readStores(page);
  expect(afterEdit.manualPrices).toEqual([
    expect.objectContaining({
      brand: "Logam Nusantara",
      publishedDate: "2026-12-15",
      buybackPerGram: 2_200_000,
      revision: 2,
    }),
  ]);
  expect(afterEdit.accounts).toEqual(before.accounts);
  expect(afterEdit.transactions).toEqual(before.transactions);
  expect(afterEdit.openings).toEqual(before.openings);
  expect(afterEdit.cache).toEqual(before.cache);

  await context.setOffline(false);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Harga Logam Nusantara" }),
  ).toBeVisible();
  await expect(row.getByText("Rp2.200.000").first()).toBeVisible();

  await page
    .getByRole("button", { name: /Hapus harga manual Logam Nusantara/ })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Hapus harga manual Logam Nusantara?",
  });
  await expect(dialog).toContainText(
    "Harga transaksi dan saldo emas tidak berubah",
  );
  await dialog.getByRole("button", { name: "Hapus harga manual" }).click();
  await expect(manualPanel(page).getByRole("status")).toContainText(
    "Harga manual dihapus.",
  );
  const afterDelete = await readStores(page);
  expect(afterDelete.manualPrices).toEqual([]);
  expect(afterDelete.accounts).toEqual(before.accounts);
  expect(afterDelete.transactions).toEqual(before.transactions);
  expect(afterDelete.openings).toEqual(before.openings);
  await expect(row).toContainText("Belum ada harga.");
});

for (const viewport of [
  { label: "desktop", width: 1440, height: 900 },
  { label: "phone", width: 390, height: 844 },
]) {
  test(`protects manual draft across navigation at ${viewport.label} viewport`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await setup(page);
    await createOpening(page, "ANTAM", "1");
    await page.getByRole("button", { name: "Isi harga manual" }).click();
    const editor = manualEditor(page);
    await editor.getByLabel("Buyback (Rp/gram)").fill("2150000");

    await page.getByRole("link", { name: "Riwayat", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(editor.getByLabel("Buyback (Rp/gram)")).toHaveValue(
      "2.150.000",
    );

    await page.getByRole("link", { name: "Beli emas" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Buang perubahan" }).click();
    await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli/);

    await page.goBack();
    await expect(
      page.getByRole("heading", { name: "Harga acuan manual" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Isi harga manual" }),
    ).toHaveCount(0);
  });
}

test("rejects a stale manual price edit across tabs and keeps the draft", async ({
  page,
  context,
}) => {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await page.getByRole("button", { name: "Isi harga manual" }).click();
  const editor = manualEditor(page);
  await editor.getByLabel("Buyback (Rp/gram)").fill("2150000");
  await editor.getByRole("button", { name: "Simpan harga manual" }).click();
  await expect(manualPanel(page).getByRole("status")).toContainText(
    "Harga manual tersimpan.",
  );

  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/emas");
  await expect(
    other.getByRole("heading", { name: "Harga acuan manual" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Ubah harga manual ANTAM/ }).click();
  await other.getByRole("button", { name: /Ubah harga manual ANTAM/ }).click();
  await page.getByLabel("Buyback (Rp/gram)").fill("2200000");
  await page.getByRole("button", { name: "Simpan perubahan harga" }).click();
  await expect(manualPanel(page).getByRole("status")).toContainText(
    "Harga manual tersimpan.",
  );
  await other.getByLabel("Buyback (Rp/gram)").fill("2300000");
  await other.getByRole("button", { name: "Simpan perubahan harga" }).click();
  await expect(other.getByRole("alert").last()).toContainText(
    "Data sudah berubah",
  );
  await expect(other.getByLabel("Buyback (Rp/gram)")).toHaveValue("2.300.000");
  await other.getByRole("button", { name: "Muat ulang harga manual" }).click();
  const reload = other.getByRole("dialog", {
    name: "Muat ulang harga manual?",
  });
  await reload.getByRole("button", { name: "Muat ulang" }).click();
  await expect(other.getByLabel("Buyback (Rp/gram)")).toHaveValue("2.200.000");
});

async function openScreenshotPage(
  browser: Browser,
  viewport: { width: number; height: number },
) {
  const context = await browser.newContext({
    viewport,
    baseURL: "http://127.0.0.1:4173",
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-12-18T03:00:00.000Z") });
  await page.route("**/gold-prices.json", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        schemaVersion: 1,
        generatedAt: "2026-12-18T03:00:00.000Z",
        prices: [
          {
            brand: "ANTAM",
            source: "fixture",
            publishedDate: "2026-12-18",
            sellPerGram: 2_500_000,
            buybackPerGram: 2_200_000,
            fetchedAt: "2026-12-18T03:00:00.000Z",
          },
        ],
      }),
    });
  });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)").fill("5000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();
  await createOpening(page, "ANTAM", "1");
  await createOpening(page, "Logam Nusantara", "0,5");
  await page.getByRole("button", { name: "Isi harga manual" }).click();
  const editor = manualEditor(page);
  await editor
    .getByLabel("Merek", { exact: true })
    .selectOption("Logam Nusantara");
  await editor.getByLabel("Buyback (Rp/gram)").fill("2325000");
  await editor.getByRole("button", { name: "Simpan harga manual" }).click();
  await expect(manualPanel(page).getByRole("status")).toContainText(
    "Harga manual tersimpan.",
  );

  await page.getByRole("button", { name: "Isi harga manual" }).click();
  const antamEditor = manualEditor(page);
  await antamEditor.getByLabel("Merek", { exact: true }).selectOption("ANTAM");
  await antamEditor.getByLabel("Buyback (Rp/gram)").fill("2150000");
  await antamEditor
    .getByRole("button", { name: "Simpan harga manual" })
    .click();
  await expect(manualPanel(page).getByRole("status")).toContainText(
    "Harga manual tersimpan.",
  );
  return { context, page };
}

test("captures manual gold price screenshots", async ({ browser }) => {
  test.skip(
    process.env.KASFLOW_CAPTURE_PRICE_REVIEW !== "1",
    "Screenshot review is captured explicitly",
  );
  const screenshotDir = "docs/review/gold-price-service";
  await mkdir(screenshotDir, { recursive: true });

  {
    const { context, page } = await openScreenshotPage(browser, {
      width: 1440,
      height: 900,
    });
    await page.screenshot({
      path: `${screenshotDir}/manual-price-desktop.png`,
      fullPage: true,
    });
    await context.close();
  }

  {
    const { context, page } = await openScreenshotPage(browser, {
      width: 390,
      height: 844,
    });
    await page.screenshot({
      path: `${screenshotDir}/manual-price-phone.png`,
      fullPage: true,
    });
    await context.close();
  }
});
