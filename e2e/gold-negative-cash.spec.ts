import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function setup(page: Page) {
  await page.clock.install({ time: instant });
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

async function readTransactions(page: Page) {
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
    const rows = await new Promise<
      Array<{
        id: string;
        revision: number;
        createdAt: string;
        kind: string;
        amount: number;
        date: string;
        gold: { brand: string; weightUnits: number; pricePerGram: number };
      }>
    >((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows;
  });
}

async function expectSavedNegativeCash(page: Page) {
  await expect(page).toHaveURL(/\/emas\/[^/]+$/);
  const detail = page.getByRole("region", { name: "Rincian transaksi emas" });
  await expect(detail).toContainText("Beli emas UBS");
  await expect(detail).toContainText("-Rp4.400.000");
  await expect(detail).toContainText("2,2000 g");
  await expect(detail.getByRole("alert")).toHaveCount(0);
  await page.reload();
  await expect(detail).toContainText("Beli emas UBS");
  await expect(detail).toContainText("-Rp4.400.000");
  await expect(detail).toContainText("2,2000 g");
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("-Rp2.400.000");
  await page.getByRole("link", { name: "Lihat emas" }).click();
  await expect(
    page.getByRole("region", { name: "Kepemilikan emas" }),
  ).toContainText("2,2000 g");
  await expect(
    page.getByRole("region", { name: "Riwayat emas" }).getByRole("link"),
  ).toHaveCount(1);
}

test("warns about negative cash in correction preview and confirmation, saves once, and survives reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page);
  await transaction(page, "Beli", "ANTAM", "1", "2026-12-15");
  const [before] = await readTransactions(page);
  expect(before).toMatchObject({
    kind: "gold_buy",
    amount: 2_000_000,
    gold: { brand: "ANTAM", weightUnits: 10000, pricePerGram: 2_000_000 },
  });

  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  await page.getByRole("link", { name: "Ubah transaksi emas" }).click();
  const form = page.getByRole("region", { name: "Form transaksi emas" });
  await form.getByLabel("Merek", { exact: true }).selectOption("UBS");
  await form.getByLabel("Berat (gram)").fill("2,2");

  const preview = form.getByRole("region", {
    name: "Pratinjau transaksi emas",
  });
  await expect(preview).toContainText("Saldo ANTAM");
  await expect(preview).toContainText("0,0000 g");
  await expect(preview).toContainText("Saldo UBS");
  await expect(preview).toContainText("2,2000 g");
  await expect(preview).toContainText("-Rp2.400.000");
  const previewWarning = preview.getByRole("alert");
  await expect(previewWarning).toHaveCount(1);
  await expect(previewWarning).toContainText("Peringatan saldo kas negatif");
  await expect(previewWarning).toContainText("Tunai");
  await expect(previewWarning).toContainText("negatif");
  await expect(previewWarning).toContainText("sebelum Rp0");
  await expect(previewWarning).toContainText("setelah -Rp2.400.000");
  await expect(previewWarning).toContainText("tetap dapat menyimpan");

  await form.getByRole("button", { name: "Tinjau perubahan" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Konfirmasi perubahan transaksi emas",
  });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("Saldo ANTAM");
  await expect(confirm).toContainText("0,0000 g");
  await expect(confirm).toContainText("Saldo UBS");
  await expect(confirm).toContainText("2,2000 g");
  await expect(confirm).toContainText("-Rp2.400.000");
  const confirmWarning = confirm.getByRole("alert");
  await expect(confirmWarning).toHaveCount(1);
  await expect(confirmWarning).toContainText("Peringatan saldo kas negatif");
  await expect(confirmWarning).toContainText("Tunai");
  await expect(confirmWarning).toContainText("sebelum Rp0");
  await expect(confirmWarning).toContainText("setelah -Rp2.400.000");
  const save = confirm.getByRole("button", { name: "Simpan perubahan" });
  await expect(save).toBeEnabled();
  await save.click();

  await expectSavedNegativeCash(page);
  const rows = await readTransactions(page);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    id: before!.id,
    createdAt: before!.createdAt,
    revision: before!.revision + 1,
    kind: "gold_buy",
    amount: 4_400_000,
    gold: { brand: "UBS", weightUnits: 22000, pricePerGram: 2_000_000 },
  });
});

test("warns about negative cash in the deletion dialog without blocking it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await createOpening(page, "ANTAM", "2");
  await transaction(page, "Jual", "ANTAM", "1", "2026-12-15");
  await transaction(page, "Beli", "UBS", "2", "2026-12-16");

  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Jual emas ANTAM/ }).click();
  const detail = page.getByRole("region", { name: "Rincian transaksi emas" });
  await detail.getByRole("button", { name: "Hapus transaksi emas" }).click();
  const dialog = page.getByRole("dialog", { name: "Hapus Jual emas ANTAM?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Saldo ANTAM");
  await expect(dialog).toContainText("2,0000 g");
  await expect(dialog).toContainText("-Rp2.000.000");
  const warning = dialog.getByRole("alert");
  await expect(warning).toHaveCount(1);
  await expect(warning).toContainText("Peringatan saldo kas negatif");
  await expect(warning).toContainText("Tunai");
  await expect(warning).toContainText("sebelum Rp0");
  await expect(warning).toContainText("setelah -Rp2.000.000");
  const remove = dialog.getByRole("button", { name: "Hapus transaksi emas" });
  await expect(remove).toBeEnabled();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(detail.getByRole("alert")).toHaveCount(0);

  await detail.getByRole("button", { name: "Hapus transaksi emas" }).click();
  await remove.click();
  await expect(page).toHaveURL(/\/emas$/);
  const rows = await readTransactions(page);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    kind: "gold_buy",
    amount: 4_000_000,
    gold: { brand: "UBS", weightUnits: 20000, pricePerGram: 2_000_000 },
  });
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("-Rp2.000.000");
});
