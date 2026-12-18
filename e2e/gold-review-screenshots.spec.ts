import { mkdir } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function openPage(
  browser: Browser,
  viewport: { width: number; height: number },
) {
  const context = await browser.newContext({
    viewport,
    baseURL: "http://127.0.0.1:4173",
  });
  const page = await context.newPage();
  await page.clock.install({ time: instant });
  return { context, page };
}

async function setup(page: Page) {
  await page.goto("/mulai");
  await page.getByLabel("Tanggal mulai pembukuan").fill("2026-12-01");
  await page.getByLabel("Saldo awal (Rp)").fill("2000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();
}

async function createOpening(page: Page, brand: string, weight: string) {
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  const editor = page.getByRole("region", { name: "Catat saldo awal" });
  await editor.getByLabel("Merek", { exact: true }).selectOption(brand);
  await editor.getByLabel("Berat (gram)").fill(weight);
  await editor.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Saldo awal emas tersimpan",
  );
}

async function transaction(
  page: Page,
  kind: "Beli" | "Jual",
  brand: string,
  weight: string,
  date: string,
) {
  await page.getByRole("link", { name: `${kind} emas`, exact: true }).click();
  await page.getByLabel("Merek", { exact: true }).selectOption(brand);
  await page.getByLabel("Berat (gram)").fill(weight);
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await page.getByLabel("Tanggal", { exact: true }).fill(date);
  await page
    .getByRole("button", {
      name: kind === "Beli" ? "Simpan pembelian" : "Simpan penjualan",
    })
    .click();
  await expect(page).toHaveURL(/\/emas$/);
}

async function seedGold(page: Page) {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await transaction(page, "Beli", "ANTAM", "0,3", "2026-12-15");
}

test("captures review-fix evidence screenshots", async ({ browser }) => {
  test.skip(
    process.env.KASFLOW_CAPTURE_REVIEW !== "1",
    "Screenshot review is captured explicitly",
  );
  const screenshotDir = "docs/review/gold-ui";
  await mkdir(screenshotDir, { recursive: true });

  {
    const { context, page } = await openPage(browser, {
      width: 1440,
      height: 900,
    });
    await seedGold(page);
    const history = page.getByRole("region", { name: "Riwayat emas" });
    await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
    await page.getByRole("link", { name: "Ubah transaksi emas" }).click();
    await page
      .getByRole("region", { name: "Form transaksi emas" })
      .getByLabel("Berat (gram)")
      .fill("0,7812");
    await page.getByRole("link", { name: "Beranda", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "Buang perubahan?" }),
    ).toBeVisible();
    await page.screenshot({
      path: `${screenshotDir}/desktop-draft-protection.png`,
    });
    await context.close();
  }

  {
    const { context, page } = await openPage(browser, {
      width: 390,
      height: 844,
    });
    await setup(page);
    await page.getByRole("link", { name: "Beli emas", exact: true }).click();
    await page.getByLabel("Berat (gram)").fill("0,3");
    await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
    await page.getByRole("link", { name: "Kembali", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "Buang perubahan?" }),
    ).toBeVisible();
    await page.screenshot({
      path: `${screenshotDir}/mobile-discard-dialog.png`,
    });
    await context.close();
  }

  {
    const { context, page } = await openPage(browser, {
      width: 1440,
      height: 900,
    });
    await setup(page);
    await createOpening(page, "ANTAM", "1");
    await transaction(page, "Beli", "UBS", "0,25", "2026-12-15");
    const history = page.getByRole("region", { name: "Riwayat emas" });
    const brandFilter = history.getByLabel("Filter merek");
    const actionFilter = history.getByLabel("Filter aksi");
    await brandFilter.selectOption("UBS");
    await actionFilter.selectOption("gold_buy");
    await history.getByRole("link", { name: /Beli emas UBS/ }).click();
    await page.getByRole("link", { name: "Ubah transaksi emas" }).click();
    const form = page.getByRole("region", { name: "Form transaksi emas" });
    await form.getByLabel("Merek", { exact: true }).selectOption("ANTAM");
    await form.getByRole("button", { name: "Tinjau perubahan" }).click();
    const confirm = page.getByRole("dialog", {
      name: "Konfirmasi perubahan transaksi emas",
    });
    await confirm.getByRole("button", { name: "Simpan perubahan" }).click();
    await page.getByRole("link", { name: "Kembali ke Emas" }).click();
    await expect(page).toHaveURL(/\/emas$/);
    await expect(brandFilter).toHaveValue("");
    await expect(actionFilter).toHaveValue("gold_buy");
    await expect(
      history.getByRole("link", { name: /Beli emas ANTAM/ }),
    ).toBeFocused();
    await page.screenshot({
      path: `${screenshotDir}/history-filter-after-brand-change.png`,
      fullPage: true,
    });
    await context.close();
  }

  {
    const { context, page } = await openPage(browser, {
      width: 1440,
      height: 900,
    });
    await setup(page);
    await transaction(page, "Beli", "ANTAM", "1", "2026-12-15");
    const history = page.getByRole("region", { name: "Riwayat emas" });
    await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
    await page.getByRole("link", { name: "Ubah transaksi emas" }).click();
    const form = page.getByRole("region", { name: "Form transaksi emas" });
    await form.getByLabel("Merek", { exact: true }).selectOption("UBS");
    await form.getByLabel("Berat (gram)").fill("2,2");
    const preview = form.getByRole("region", {
      name: "Pratinjau transaksi emas",
    });
    await expect(preview.getByRole("alert")).toContainText(
      "Peringatan saldo kas negatif",
    );
    await expect(preview).toContainText("-Rp2.400.000");
    await page.screenshot({
      path: `${screenshotDir}/negative-cash-correction-preview.png`,
      fullPage: true,
    });
    await context.close();
  }

  {
    const { context, page } = await openPage(browser, {
      width: 390,
      height: 844,
    });
    await setup(page);
    await createOpening(page, "ANTAM", "2");
    await transaction(page, "Jual", "ANTAM", "1", "2026-12-15");
    await transaction(page, "Beli", "UBS", "2", "2026-12-16");
    const history = page.getByRole("region", { name: "Riwayat emas" });
    await history.getByRole("link", { name: /Jual emas ANTAM/ }).click();
    const detail = page.getByRole("region", { name: "Rincian transaksi emas" });
    await detail.getByRole("button", { name: "Hapus transaksi emas" }).click();
    const dialog = page.getByRole("dialog", { name: "Hapus Jual emas ANTAM?" });
    await expect(dialog.getByRole("alert")).toContainText(
      "Peringatan saldo kas negatif",
    );
    await expect(dialog).toContainText("-Rp2.000.000");
    await page.screenshot({
      path: `${screenshotDir}/negative-cash-deletion-dialog.png`,
    });
    await context.close();
  }

  {
    const { context, page } = await openPage(browser, {
      width: 390,
      height: 844,
    });
    await setup(page);
    await page.getByRole("button", { name: "Catat saldo awal" }).click();
    const weight = page.getByLabel("Berat (gram)");
    await weight.fill("0,00001");
    await page.getByRole("button", { name: "Simpan saldo awal" }).click();
    await expect(page.getByRole("alert")).toContainText("empat desimal");
    await expect(weight).toBeFocused();
    await page.screenshot({
      path: `${screenshotDir}/opening-validation-field.png`,
      fullPage: true,
    });
    await context.close();
  }
});
