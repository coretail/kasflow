import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function setup(page: Page, balance = "2000000") {
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)").fill(balance);
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();
}

async function opening(page: Page, amount: string) {
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  await page.getByLabel("Berat (gram)").fill(amount);
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText("tersimpan");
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
    const rows = await new Promise<
      Array<{
        kind: string;
        amount: number;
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

test("AC16: purchases and sales reconcile grams and investment cash without income or expenses", async ({
  page,
}) => {
  await setup(page);
  await opening(page, "1");
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  await page.getByLabel("Berat (gram)").fill("0,125");
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  const preview = page.getByRole("region", {
    name: "Pratinjau transaksi emas",
  });
  await expect(preview).toContainText("Rp250.000");
  await expect(preview).toContainText("1,1250 g");
  await expect(preview).toContainText("Rp1.750.000");
  await page.getByLabel("Catatan (opsional)").fill("contoh sintetis");
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  await expect(page.getByText("Transaksi emas tersimpan.")).toBeVisible();
  await page.getByRole("link", { name: "Jual emas", exact: true }).click();
  await expect(page.getByText(/Saldo ANTAM saat ini:/)).toContainText(
    "1,1250 g",
  );
  await page.getByLabel("Berat (gram)").fill("0.025");
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2100000");
  await expect(preview).toContainText("Rp52.500");
  await expect(preview).toContainText("1,1000 g");
  await expect(preview).toContainText("Rp1.802.500");
  await page.getByRole("button", { name: "Simpan penjualan" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  await page.reload();
  await expect(page.getByText("1,1000 g").first()).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.802.500");
  const rows = await transactions(page);
  expect(rows).toHaveLength(2);
  expect(rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "gold_buy",
        amount: 250000,
        gold: { brand: "ANTAM", weightUnits: 1250, pricePerGram: 2000000 },
      }),
      expect.objectContaining({
        kind: "gold_sell",
        amount: 52500,
        gold: { brand: "ANTAM", weightUnits: 250, pricePerGram: 2100000 },
      }),
    ]),
  );
  expect(
    rows.filter((row) => row.kind === "income" || row.kind === "expense"),
  ).toHaveLength(0);
});

test("AC18: validates precision and price, warns on negative cash, and prevents double save offline", async ({
  page,
  context,
}) => {
  await setup(page, "100");
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("gold");
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
  const gram = page.getByLabel("Berat (gram)");
  const price = page.getByLabel("Harga saat transaksi (Rp/gram)");
  await gram.fill("0,00001");
  await price.fill("2005000");
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page.getByRole("alert")).toContainText("empat desimal");
  await expect(gram).toBeFocused();
  await gram.fill("0.0001");
  await price.fill("0");
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page.getByRole("alert")).toContainText("Rupiah positif");
  await expect(price).toBeFocused();
  await price.fill("");
  await price.pressSequentially("2005000");
  await expect(price).toHaveValue("2.005.000");
  const preview = page.getByRole("region", {
    name: "Pratinjau transaksi emas",
  });
  await expect(preview).toContainText("Rp201");
  await expect(preview).toContainText("negatif");
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.locator("main")).not.toContainText("2.005.000");
  await expect(gram).toHaveCount(0);
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(gram).toHaveValue("0.0001");
  await context.setOffline(true);
  await page.locator("form").evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(page).toHaveURL(/\/emas$/);
  const rows = await transactions(page);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    kind: "gold_buy",
    amount: 201,
    gold: { weightUnits: 1, pricePerGram: 2005000 },
  });
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText("0,0001 g").first()).toBeVisible();
});

test("rejects insufficient brand stock and protects an unfinished draft", async ({
  page,
}) => {
  await setup(page);
  await page.getByRole("link", { name: "Jual emas", exact: true }).click();
  await page.getByLabel("Merek", { exact: true }).selectOption("UBS");
  await expect(page.getByText(/Saldo UBS saat ini:/)).toContainText("0,0000 g");
  await page.getByLabel("Berat (gram)").fill("0,1");
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await expect(page.getByRole("status")).toContainText(
    "UBS tidak cukup pada 2026-12-16",
  );
  await page.getByRole("button", { name: "Simpan penjualan" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "UBS tidak cukup pada 2026-12-16",
  );
  await expect(page.getByLabel("Berat (gram)")).toBeFocused();
  await page.getByRole("link", { name: "Kembali", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("0,1");
  expect(await transactions(page)).toHaveLength(0);
});

test("accepts a custom brand and keeps the mobile form within the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await setup(page);
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  await page.getByLabel("Merek", { exact: true }).selectOption("Lainnya");
  await page.getByLabel("Berat (gram)").fill("0,125");
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page.getByLabel("Nama merek")).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("nama merek");
  await page.getByLabel("Nama merek").fill("  logam  nusantara ");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  expect(await transactions(page)).toEqual([
    expect.objectContaining({
      kind: "gold_buy",
      gold: expect.objectContaining({
        brand: "Logam Nusantara",
        weightUnits: 1250,
      }),
    }),
  ]);
});
