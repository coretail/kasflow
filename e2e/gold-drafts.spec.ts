import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");
const blockerWarnings = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const warnings: string[] = [];
  blockerWarnings.set(page, warnings);
  page.on("console", (message) => {
    if (message.text().includes("A router only supports one blocker at a time"))
      warnings.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(blockerWarnings.get(page) ?? []).toEqual([]);
});

async function setup(page: Page) {
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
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

async function buy(page: Page, weight = "0,3") {
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  await page.getByLabel("Berat (gram)").fill(weight);
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page).toHaveURL(/\/emas$/);
}

async function seedGold(page: Page) {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await buy(page);
}

async function readStores(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("kasflow");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(
      ["goldOpenings", "transactions", "accounts"],
      "readonly",
    );
    const all = (name: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const [openings, transactions, accounts] = await Promise.all([
      all("goldOpenings"),
      all("transactions"),
      all("accounts"),
    ]);
    db.close();
    return { openings, transactions, accounts };
  });
}

async function openEditTransaction(page: Page) {
  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  await page
    .getByRole("region", { name: "Rincian transaksi emas" })
    .getByRole("link", { name: "Ubah transaksi emas" })
    .click();
  return page.getByRole("region", { name: "Form transaksi emas" });
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`opening draft is protected on history navigation at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await seedGold(page);
    const before = await readStores(page);
    await page
      .getByRole("button", { name: "Koreksi saldo awal ANTAM" })
      .click();
    const editor = page.getByRole("region", {
      name: "Koreksi saldo awal ANTAM",
    });
    await editor.getByLabel("Berat (gram)").fill("1,2345");
    const history = page.getByRole("region", { name: "Riwayat emas" });
    const row = history.getByRole("link", { name: /Beli emas ANTAM/ });

    await row.click();
    const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/emas$/);
    await expect(editor.getByLabel("Berat (gram)")).toHaveValue("1,2345");
    expect(await readStores(page)).toEqual(before);

    await row.click();
    await dialog.getByRole("button", { name: "Buang perubahan" }).click();
    await expect(
      page.getByRole("region", { name: "Rincian transaksi emas" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/emas\/[^/]+$/);
    expect(await readStores(page)).toEqual(before);

    await page.getByRole("link", { name: "Kembali ke Emas" }).click();
    await expect(page).toHaveURL(/\/emas$/);
    await expect(
      page.getByRole("dialog", { name: "Buang perubahan?" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Koreksi saldo awal ANTAM" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Catat saldo awal" }),
    ).toBeVisible();
    expect(await readStores(page)).toEqual(before);
  });

  test(`transaction draft is protected from app navigation at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await seedGold(page);
    const before = await readStores(page);
    const form = await openEditTransaction(page);
    const weight = form.getByLabel("Berat (gram)");
    await weight.fill("0,7812");

    const openingAction = page.locator("button", {
      hasText: "Catat saldo awal",
    });
    await expect(openingAction).toHaveCount(1);
    await expect(openingAction).toBeDisabled();
    await expect(
      page.getByRole("region", { name: "Catat saldo awal" }),
    ).toHaveCount(0);

    const home = page.getByRole("link", { name: "Beranda", exact: true });
    await home.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/emas\/[^/]+\/ubah$/);
    await expect(weight).toHaveValue("0,7812");
    await expect(home).toBeFocused();
    expect(await readStores(page)).toEqual(before);

    await home.click();
    await dialog.getByRole("button", { name: "Buang perubahan" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(dialog).toHaveCount(0);
    expect(await readStores(page)).toEqual(before);
  });
}

test("opening draft is discarded cleanly and a clean editor closes on navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedGold(page);
  const before = await readStores(page);
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  const editor = page.getByRole("region", { name: "Catat saldo awal" });
  await editor.getByLabel("Berat (gram)").fill("1,2345");
  const history = page.getByRole("region", { name: "Riwayat emas" });
  const row = history.getByRole("link", { name: /Beli emas ANTAM/ });

  await row.click();
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await dialog.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(/\/emas\/[^/]+$/);
  await page.getByRole("link", { name: "Kembali ke Emas" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Catat saldo awal" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Berat (gram)")).toHaveCount(0);
  expect(await readStores(page)).toEqual(before);

  await page.getByRole("button", { name: "Koreksi saldo awal ANTAM" }).click();
  await expect(
    page.getByRole("region", { name: "Koreksi saldo awal ANTAM" }),
  ).toBeVisible();
  await row.click();
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Rincian transaksi emas" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Kembali ke Emas" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  await expect(
    page.getByRole("region", { name: "Koreksi saldo awal ANTAM" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Catat saldo awal" }),
  ).toBeVisible();
});

test("transaction draft protects browser Back and keeps validation failures protected", async ({
  page,
}) => {
  await seedGold(page);
  const before = await readStores(page);
  const form = await openEditTransaction(page);
  const weight = form.getByLabel("Berat (gram)");
  await weight.fill("0,7812");
  await weight.focus();
  await page.goBack();
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(page).toHaveURL(/\/emas\/[^/]+\/ubah$/);
  await expect(weight).toHaveValue("0,7812");
  await expect(weight).toBeFocused();
  await page.goBack();
  await dialog.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(/\/emas\/[^/]+$/);
  expect(await readStores(page)).toEqual(before);

  const again = await openEditTransaction(page);
  await again.getByLabel("Berat (gram)").fill("0,00001");
  await again.getByRole("button", { name: "Tinjau perubahan" }).click();
  await expect(again.getByRole("alert")).toContainText("empat desimal");
  await expect(page.getByText("Transaksi emas tersimpan.")).toHaveCount(0);
  const home = page.getByRole("link", { name: "Beranda", exact: true });
  await home.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(again.getByLabel("Berat (gram)")).toHaveValue("0,00001");
  expect(await readStores(page)).toEqual(before);
});

test("save success navigates without discard prompt, and privacy keeps the draft", async ({
  page,
}) => {
  await seedGold(page);
  await openEditTransaction(page);
  const home = page.getByRole("link", { name: "Beranda", exact: true });
  await home.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toHaveCount(0);

  await page.getByRole("link", { name: "Lihat emas" }).click();
  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  await page
    .getByRole("region", { name: "Rincian transaksi emas" })
    .getByRole("link", { name: "Ubah transaksi emas" })
    .click();
  const edit = page.getByRole("region", { name: "Form transaksi emas" });
  await edit.getByLabel("Berat (gram)").fill("0,5");
  await edit.getByRole("button", { name: "Tinjau perubahan" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Konfirmasi perubahan transaksi emas",
  });
  await confirm.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByRole("region", { name: "Rincian transaksi emas" }),
  ).toContainText("0,5000 g");
  await expect(page.getByText("Transaksi emas tersimpan.")).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toHaveCount(0);

  await page
    .getByRole("region", { name: "Rincian transaksi emas" })
    .getByRole("link", { name: "Ubah transaksi emas" })
    .click();
  const second = page.getByRole("region", { name: "Form transaksi emas" });
  await second.getByLabel("Berat (gram)").fill("0,4");
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.getByLabel("Berat (gram)")).toHaveCount(0);
  await home.click();
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(
    page
      .getByRole("region", { name: "Form transaksi emas" })
      .getByLabel("Berat (gram)"),
  ).toHaveValue("0,4");
});

test("cross-tab changes keep an active draft and its navigation protection", async ({
  page,
  context,
}) => {
  await seedGold(page);
  await page.getByRole("button", { name: "Koreksi saldo awal ANTAM" }).click();
  const editor = page.getByRole("region", {
    name: "Koreksi saldo awal ANTAM",
  });
  await editor.getByLabel("Berat (gram)").fill("3");
  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/emas");
  await other.getByRole("button", { name: "Koreksi saldo awal ANTAM" }).click();
  await other
    .getByRole("region", { name: "Koreksi saldo awal ANTAM" })
    .getByLabel("Berat (gram)")
    .fill("2");
  await other.getByRole("button", { name: "Tinjau koreksi" }).click();
  await other.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(other.getByText("2,0000 g").first()).toBeVisible();
  await expect(editor.getByLabel("Berat (gram)")).toHaveValue("3");

  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(editor.getByLabel("Berat (gram)")).toHaveValue("3");
  expect((await readStores(page)).openings).toEqual([
    expect.objectContaining({
      brand: "ANTAM",
      weightUnits: 20000,
      revision: 2,
    }),
  ]);
});

test("gold editor from general history protects its draft", async ({
  page,
}) => {
  await seedGold(page);
  const before = await readStores(page);
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  const list = page.getByRole("region", { name: "Daftar transaksi" });
  await list.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  await page
    .getByRole("region", { name: "Rincian transaksi emas" })
    .getByRole("link", { name: "Ubah transaksi emas" })
    .click();
  await expect(page).toHaveURL(/\/riwayat\/[^/]+\/ubah$/);
  const form = page.getByRole("region", { name: "Form transaksi emas" });
  const weight = form.getByLabel("Berat (gram)");
  await weight.fill("0,2");
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(weight).toHaveValue("0,2");
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await dialog.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(/\/riwayat$/);
  expect(await readStores(page)).toEqual(before);
});
