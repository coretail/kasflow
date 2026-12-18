import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function setup(page: Page) {
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)").fill("2000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function openGold(page: Page) {
  await page.getByRole("link", { name: "Lihat emas" }).click();
  await expect(
    page.getByRole("heading", { name: "Tabungan emas" }),
  ).toBeVisible();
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

async function goldTransaction(
  page: Page,
  kind: "Beli" | "Jual",
  brand: string,
  weight: string,
  date = "2026-12-16",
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
  await expect(page.getByText("Transaksi emas tersimpan.")).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toHaveCount(0);
}

async function readTransactions(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("kasflow");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction("transactions", "readonly");
    const req = tx.objectStore("transactions").getAll();
    const rows = await new Promise<Array<Record<string, unknown>>>(
      (resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      },
    );
    db.close();
    return rows;
  });
}

test("returns to Beranda after Tambah then Emas saves or cancels without duplicate history", async ({
  page,
}) => {
  await setup(page);
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await expect(page).toHaveURL(/\/baru$/);
  await page.getByLabel("Jenis transaksi").selectOption("gold");
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
  await page.getByLabel("Berat (gram)").fill("0,125");
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "Beranda", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Transaksi emas tersimpan.")).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toHaveCount(0);
  expect(await readTransactions(page)).toHaveLength(1);

  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("gold");
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "Beranda", level: 1 }),
  ).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
  const form = page.getByRole("region", { name: "Form transaksi emas" });
  await form.getByRole("link", { name: "Kembali", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Transaksi emas tersimpan.")).toHaveCount(0);
  expect(await readTransactions(page)).toHaveLength(1);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`restores filters, scroll, and focus after cancelling a purchase at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await setup(page);
    await openGold(page);
    await createOpening(page, "UBS", "1");
    await goldTransaction(page, "Beli", "UBS", "0,1");
    await goldTransaction(page, "Beli", "UBS", "0,1");
    await goldTransaction(page, "Beli", "UBS", "0,1");
    const history = page.getByRole("region", { name: "Riwayat emas" });
    const brandFilter = history.getByLabel("Filter merek");
    const actionFilter = history.getByLabel("Filter aksi");
    await brandFilter.selectOption("UBS");
    await actionFilter.selectOption("gold_buy");
    await expect(
      history.getByRole("link", { name: /Beli emas UBS/ }),
    ).toHaveCount(3);
    const beforeTransactions = await readTransactions(page);
    const scroll = await page.evaluate(() => {
      const max = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      window.scrollTo(0, Math.min(180, max));
      return window.scrollY;
    });
    const buy = page.getByRole("link", { name: "Beli emas", exact: true });
    await buy.evaluate((element: HTMLAnchorElement) => element.click());
    const form = page.getByRole("region", { name: "Form transaksi emas" });
    await expect(form).toBeVisible();
    const weight = form.getByLabel("Berat (gram)");
    await weight.fill("0,5");
    await form.getByRole("link", { name: "Kembali", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(weight).toHaveValue("0,5");
    await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
    await form.getByRole("link", { name: "Kembali", exact: true }).click();
    await dialog.getByRole("button", { name: "Buang perubahan" }).click();
    await expect(page).toHaveURL(/\/emas$/);
    await expect(brandFilter).toHaveValue("UBS");
    await expect(actionFilter).toHaveValue("gold_buy");
    await expect(buy).toBeFocused();
    expect(
      Math.abs((await page.evaluate(() => window.scrollY)) - scroll),
    ).toBeLessThanOrEqual(2);
    expect(await readTransactions(page)).toEqual(beforeTransactions);
  });

  test(`keeps active filters and history clean after saving a sale at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await setup(page);
    await openGold(page);
    await createOpening(page, "UBS", "1");
    await goldTransaction(page, "Beli", "UBS", "0,25");
    const history = page.getByRole("region", { name: "Riwayat emas" });
    const brandFilter = history.getByLabel("Filter merek");
    const actionFilter = history.getByLabel("Filter aksi");
    await brandFilter.selectOption("UBS");
    await actionFilter.selectOption("gold_buy");
    await goldTransaction(page, "Jual", "UBS", "0,1");
    await expect(brandFilter).toHaveValue("UBS");
    await expect(actionFilter).toHaveValue("gold_buy");
    await expect(
      page.getByRole("link", { name: "Jual emas", exact: true }),
    ).toBeFocused();
    const rows = await readTransactions(page);
    expect(rows.map((row) => row.kind).sort()).toEqual([
      "gold_buy",
      "gold_sell",
    ]);

    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: "Beranda", level: 1 }),
    ).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\/emas$/);
    await expect(
      page.getByRole("heading", { name: "Tabungan emas" }),
    ).toBeVisible();
  });
}

test("protects a new gold draft from browser Back and then restores the filtered list", async ({
  page,
}) => {
  await setup(page);
  await openGold(page);
  await createOpening(page, "UBS", "1");
  await goldTransaction(page, "Beli", "UBS", "0,25");
  const history = page.getByRole("region", { name: "Riwayat emas" });
  const brandFilter = history.getByLabel("Filter merek");
  const actionFilter = history.getByLabel("Filter aksi");
  await brandFilter.selectOption("UBS");
  await actionFilter.selectOption("gold_buy");
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  const form = page.getByRole("region", { name: "Form transaksi emas" });
  const weight = form.getByLabel("Berat (gram)");
  await weight.fill("0,5");
  const before = await readTransactions(page);
  await page.goBack();
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
  await expect(weight).toHaveValue("0,5");
  await page.goBack();
  await dialog.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  await expect(brandFilter).toHaveValue("UBS");
  await expect(actionFilter).toHaveValue("gold_buy");
  expect(await readTransactions(page)).toEqual(before);
});

test("resets an unavailable brand filter after a cross-tab edit while the gold form is open", async ({
  page,
  context,
}) => {
  await setup(page);
  await openGold(page);
  await goldTransaction(page, "Beli", "UBS", "0,25");
  const history = page.getByRole("region", { name: "Riwayat emas" });
  const brandFilter = history.getByLabel("Filter merek");
  const actionFilter = history.getByLabel("Filter aksi");
  await brandFilter.selectOption("UBS");
  await actionFilter.selectOption("gold_buy");
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Form transaksi emas" }),
  ).toBeVisible();

  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/emas");
  const otherHistory = other.getByRole("region", { name: "Riwayat emas" });
  await otherHistory.getByRole("link", { name: /Beli emas UBS/ }).click();
  await other.getByRole("link", { name: "Ubah transaksi emas" }).click();
  const otherForm = other.getByRole("region", { name: "Form transaksi emas" });
  await otherForm.getByLabel("Merek", { exact: true }).selectOption("ANTAM");
  await otherForm.getByRole("button", { name: "Tinjau perubahan" }).click();
  await other
    .getByRole("dialog", { name: "Konfirmasi perubahan transaksi emas" })
    .getByRole("button", { name: "Simpan perubahan" })
    .click();
  await expect(
    other.getByRole("region", { name: "Rincian transaksi emas" }),
  ).toContainText("Beli emas ANTAM");

  await page
    .getByRole("region", { name: "Form transaksi emas" })
    .getByRole("link", { name: "Kembali", exact: true })
    .click();
  await expect(page).toHaveURL(/\/emas$/);
  await expect(brandFilter).toHaveValue("");
  await expect(actionFilter).toHaveValue("gold_buy");
  await expect(
    history.getByRole("option", { name: "UBS", exact: true }),
  ).toHaveCount(0);
  await expect(
    history.getByRole("link", { name: /Beli emas ANTAM/ }),
  ).toBeVisible();
});
