import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function setup(page: Page) {
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)").fill("2000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();
}

async function readState(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("kasflow");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["accounts", "transactions"], "readonly");
    const all = (name: string) =>
      new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const [accounts, transactions] = await Promise.all([
      all("accounts"),
      all("transactions"),
    ]);
    db.close();
    return { accounts, transactions };
  });
}

async function writePurchaseAsOtherConnection(page: Page, accountId: string) {
  await page.evaluate(async (accountId) => {
    const request = indexedDB.open("kasflow");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const now = new Date().toISOString();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("transactions", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      tx.objectStore("transactions").put({
        id: crypto.randomUUID(),
        kind: "gold_buy",
        accountId,
        amount: 2000000,
        date: "2026-12-16",
        title: "Beli emas ANTAM",
        notes: null,
        gold: {
          brand: "ANTAM",
          weightUnits: 10000,
          pricePerGram: 2000000,
        },
        categoryId: null,
        destinationId: null,
        liabilityId: null,
        fee: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      });
    });
    db.close();
    const form = document.querySelector("form");
    if (!form) throw new Error("Form transaksi emas tidak tersedia");
    form.requestSubmit();
  }, accountId);
}

test("reviews a stale cross-connection purchase impact before committing", async ({
  page,
}) => {
  await setup(page);
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  const weight = page.getByLabel("Berat (gram)");
  const price = page.getByLabel("Harga saat transaksi (Rp/gram)");
  await weight.fill("1");
  await price.fill("2000000");
  const preview = page.getByRole("region", {
    name: "Pratinjau transaksi emas",
  });
  await expect(preview).toContainText("Sebelum Rp2.000.000");
  await expect(preview).toContainText("Setelah Rp0");
  await expect(preview).toContainText("1,0000 g");
  const { accounts } = await readState(page);
  const accountId = accounts[0]!.id as string;

  await writePurchaseAsOtherConnection(page, accountId);
  const dialog = page.getByRole("dialog", {
    name: "Saldo berubah sejak pratinjau",
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Sebelum Rp0");
  await expect(dialog).toContainText("Setelah -Rp2.000.000");
  await expect(dialog).toContainText("2,0000 g");
  await expect(dialog).toContainText("Saldo kas rekening akan negatif");
  await expect(weight).toHaveValue("1");
  await expect(price).toHaveValue("2.000.000");
  expect((await readState(page)).transactions).toHaveLength(1);

  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(weight).toHaveValue("1");
  await expect(preview).toContainText("Pratinjau terbaru");
  expect((await readState(page)).transactions).toHaveLength(1);

  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Simpan dengan dampak terbaru" })
    .click();
  await expect(page).toHaveURL(/\/emas$/);
  await expect(page.getByText("Transaksi emas tersimpan.")).toBeVisible();
  const after = await readState(page);
  expect(after.transactions).toHaveLength(2);
  await page.reload();
  await expect(page.getByText("2,0000 g").first()).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("-Rp2.000.000");
});
