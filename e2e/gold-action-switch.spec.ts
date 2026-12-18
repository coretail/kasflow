import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");
const desktopViewports = [
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];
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

type Action = "Beli" | "Jual";
type FormMode = "buy" | "sell";

function routeAction(action: Action) {
  return action === "Beli" ? "beli" : "jual";
}

function mode(action: Action): FormMode {
  return action === "Beli" ? "buy" : "sell";
}

async function setup(page: Page, viewport = desktopViewports[1]!) {
  await page.setViewportSize(viewport);
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Tanggal mulai pembukuan").fill("2026-12-01");
  await page.getByLabel("Saldo awal (Rp)").fill("5000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("link", { name: "Lihat emas" }).click();
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  const editor = page.getByRole("region", { name: "Catat saldo awal" });
  await editor.getByLabel("Merek", { exact: true }).selectOption("ANTAM");
  await editor.getByLabel("Berat (gram)").fill("1");
  await editor.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Saldo awal emas tersimpan",
  );
}

function formRegion(page: Page) {
  return page.getByRole("region", { name: "Form transaksi emas" });
}

async function leftAction(page: Page, action: Action) {
  await page.getByRole("link", { name: `${action} emas`, exact: true }).click();
}

async function openAction(page: Page, action: Action) {
  await leftAction(page, action);
  await expect(page).toHaveURL(
    new RegExp(`/emas/baru\\?aksi=${routeAction(action)}$`),
  );
  return formRegion(page);
}

async function switchWithoutDraft(page: Page, action: Action) {
  await leftAction(page, action);
  const form = formRegion(page);
  await expect(page).toHaveURL(
    new RegExp(`/emas/baru\\?aksi=${routeAction(action)}$`),
  );
  await expect(form.getByLabel("Aksi", { exact: true })).toHaveValue(
    action === "Beli" ? "gold_buy" : "gold_sell",
  );
  await expect(
    form.getByRole("button", {
      name: action === "Beli" ? "Simpan pembelian" : "Simpan penjualan",
    }),
  ).toBeVisible();
  await expect(
    form.getByRole("button", {
      name: action === "Beli" ? "Simpan penjualan" : "Simpan pembelian",
    }),
  ).toHaveCount(0);
  const preview = form.getByRole("region", {
    name: "Pratinjau transaksi emas",
  });
  await expect(preview).toContainText(
    action === "Beli" ? "Total debit" : "Total kredit",
  );
  if (action === "Jual") {
    await expect(form.getByText(/Saldo ANTAM saat ini:/)).toContainText(
      "1,0000 g",
    );
  }
  return form;
}

async function readStores(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("kasflow");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(
      ["accounts", "transactions", "goldOpenings"],
      "readonly",
    );
    const all = (name: string) =>
      new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const [accounts, transactions, openings] = await Promise.all([
      all("accounts"),
      all("transactions"),
      all("goldOpenings"),
    ]);
    db.close();
    return { accounts, transactions, openings };
  });
}

async function fillDraft(page: Page, form: ReturnType<typeof formRegion>) {
  const { accounts } = await readStores(page);
  const accountId = accounts[0]!.id as string;
  await form.getByLabel("Merek", { exact: true }).selectOption("ANTAM");
  await form.getByLabel("Berat (gram)").fill("0,4");
  await form.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await form.getByLabel("Rekening").selectOption(accountId);
  await form.getByLabel("Tanggal", { exact: true }).fill("2026-12-15");
  await form.getByLabel("Catatan (opsional)").fill("draft sintetis");
  return accountId;
}

async function expectDraft(
  form: ReturnType<typeof formRegion>,
  accountId: string,
  action: Action,
) {
  await expect(form.getByLabel("Aksi", { exact: true })).toHaveValue(
    action === "Beli" ? "gold_buy" : "gold_sell",
  );
  await expect(form.getByLabel("Merek", { exact: true })).toHaveValue("ANTAM");
  await expect(form.getByLabel("Berat (gram)")).toHaveValue("0,4");
  await expect(form.getByLabel("Harga saat transaksi (Rp/gram)")).toHaveValue(
    "2.000.000",
  );
  await expect(form.getByLabel("Rekening")).toHaveValue(accountId);
  await expect(form.getByLabel("Tanggal", { exact: true })).toHaveValue(
    "2026-12-15",
  );
  await expect(form.getByLabel("Catatan (opsional)")).toHaveValue(
    "draft sintetis",
  );
  const preview = form.getByRole("region", {
    name: "Pratinjau transaksi emas",
  });
  await expect(preview).toContainText(
    action === "Beli" ? "Total debit" : "Total kredit",
  );
  await expect(preview).toContainText("Rp800.000");
}

async function expectCleanDraft(
  form: ReturnType<typeof formRegion>,
  action: Action,
) {
  await expect(form.getByLabel("Aksi", { exact: true })).toHaveValue(
    action === "Beli" ? "gold_buy" : "gold_sell",
  );
  await expect(form.getByLabel("Merek", { exact: true })).toHaveValue("ANTAM");
  await expect(form.getByLabel("Berat (gram)")).toHaveValue("");
  await expect(form.getByLabel("Harga saat transaksi (Rp/gram)")).toHaveValue(
    "",
  );
  await expect(form.getByLabel("Tanggal", { exact: true })).toHaveValue(
    "2026-12-16",
  );
  await expect(form.getByLabel("Catatan (opsional)")).toHaveValue("");
  await expect(form.getByRole("alert")).toHaveCount(0);
}

for (const viewport of desktopViewports) {
  for (const [source, target] of [
    ["Beli", "Jual"],
    ["Jual", "Beli"],
  ] as const) {
    test(`${source} to ${target} without a draft saves the selected ${target} at ${viewport.width}px`, async ({
      page,
    }) => {
      await setup(page, viewport);
      const initialForm = await openAction(page, source);
      await expect(initialForm.getByLabel("Aksi", { exact: true })).toHaveValue(
        source === "Beli" ? "gold_buy" : "gold_sell",
      );
      const form = await switchWithoutDraft(page, target);
      await form.getByLabel("Berat (gram)").fill("0,25");
      await form.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
      const preview = form.getByRole("region", {
        name: "Pratinjau transaksi emas",
      });
      await expect(preview).toContainText("Rp500.000");
      if (target === "Jual") {
        await expect(preview).toContainText("Total kredit");
        await expect(preview).toContainText("0,7500 g");
        await expect(preview).toContainText("Rp5.500.000");
      } else {
        await expect(preview).toContainText("Total debit");
        await expect(preview).toContainText("1,2500 g");
        await expect(preview).toContainText("Rp4.500.000");
      }
      await form
        .getByRole("button", {
          name: target === "Beli" ? "Simpan pembelian" : "Simpan penjualan",
        })
        .click();
      await expect(page).toHaveURL(/\/emas$/);
      await expect(page.getByText("Transaksi emas tersimpan.")).toBeVisible();
      await expect(
        page.getByRole("dialog", { name: "Buang perubahan?" }),
      ).toHaveCount(0);
      const stores = await readStores(page);
      expect(stores.transactions).toHaveLength(1);
      expect(stores.transactions[0]).toMatchObject({
        kind: mode(target) === "sell" ? "gold_sell" : "gold_buy",
        amount: 500000,
        gold: { brand: "ANTAM", weightUnits: 2500, pricePerGram: 2000000 },
      });
      expect(
        stores.transactions.filter(
          (row) => row.kind === "income" || row.kind === "expense",
        ),
      ).toHaveLength(0);

      await page.reload();
      const holdings = page.getByRole("region", { name: "Kepemilikan emas" });
      await expect(holdings).toContainText(
        target === "Jual" ? "0,7500 g" : "1,2500 g",
      );
      await page.goBack();
      await expect(page).toHaveURL(/\/$/);
      await expect(
        page.getByRole("heading", { name: "Beranda", level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Saldo aktual" }),
      ).toContainText(target === "Jual" ? "Rp5.500.000" : "Rp4.500.000");
      expect((await readStores(page)).transactions).toHaveLength(1);
    });

    test(`${source} to ${target} with a draft protects cancel and discard at ${viewport.width}px`, async ({
      page,
    }) => {
      await setup(page, viewport);
      const form = await openAction(page, source);
      const accountId = await fillDraft(page, form);
      const beforeStores = await readStores(page);
      await leftAction(page, target);
      const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Batal" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(
        new RegExp(`/emas/baru\\?aksi=${routeAction(source)}$`),
      );
      await expectDraft(form, accountId, source);
      expect(await readStores(page)).toEqual(beforeStores);

      await leftAction(page, target);
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Buang perubahan" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(
        new RegExp(`/emas/baru\\?aksi=${routeAction(target)}$`),
      );
      const switched = formRegion(page);
      await expectCleanDraft(switched, target);
      await expect(
        switched.getByRole("button", {
          name: target === "Beli" ? "Simpan pembelian" : "Simpan penjualan",
        }),
      ).toBeVisible();
      await expect(
        switched.getByRole("button", {
          name: target === "Beli" ? "Simpan penjualan" : "Simpan pembelian",
        }),
      ).toHaveCount(0);
      await expect(
        switched.getByText(/Pratinjau terbaru dari data tersimpan/),
      ).toHaveCount(0);
      expect((await readStores(page)).transactions).toHaveLength(0);
    });
  }
}

test("keeps history clean across repeated desktop action switches, Back/Forward, and Kembali", async ({
  page,
}) => {
  await setup(page);
  await openAction(page, "Beli");
  const form = formRegion(page);
  const length = await page.evaluate(() => history.length);
  await leftAction(page, "Jual");
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=jual$/);
  await expect(form.getByLabel("Aksi", { exact: true })).toHaveValue(
    "gold_sell",
  );
  await leftAction(page, "Beli");
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
  await expect(form.getByLabel("Aksi", { exact: true })).toHaveValue(
    "gold_buy",
  );
  expect(await page.evaluate(() => history.length)).toBe(length);

  await leftAction(page, "Jual");
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=jual$/);
  await expect(form.getByLabel("Aksi", { exact: true })).toHaveValue(
    "gold_sell",
  );
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.goBack();
  await expect(page).toHaveURL(/\/emas$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=jual$/);
  const restored = formRegion(page);
  await expect(restored.getByLabel("Aksi", { exact: true })).toHaveValue(
    "gold_sell",
  );
  await expect(
    restored.getByRole("button", { name: "Simpan penjualan" }),
  ).toBeVisible();
  await expect(
    restored.getByRole("button", { name: "Simpan pembelian" }),
  ).toHaveCount(0);
  await expect(restored.getByLabel("Berat (gram)")).toHaveValue("");
  await restored.getByRole("link", { name: "Kembali", exact: true }).click();
  await expect(page).toHaveURL(/\/emas$/);
  expect((await readStores(page)).transactions).toHaveLength(0);
});

test("changing the action through the form dropdown keeps inputs and saves the selected action", async ({
  page,
}) => {
  await setup(page);
  const form = await openAction(page, "Beli");
  const accountId = await fillDraft(page, form);
  await form.getByLabel("Aksi", { exact: true }).selectOption("gold_sell");
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
  await expectDraft(form, accountId, "Jual");
  await expect(
    form.getByRole("button", { name: "Simpan penjualan" }),
  ).toBeVisible();
  await expect(
    form.getByRole("button", { name: "Simpan pembelian" }),
  ).toHaveCount(0);
  await form.getByLabel("Aksi", { exact: true }).selectOption("gold_buy");
  await expectDraft(form, accountId, "Beli");
  await expect(
    form.getByRole("button", { name: "Simpan pembelian" }),
  ).toBeVisible();
  await expect(
    form.getByRole("button", { name: "Simpan penjualan" }),
  ).toHaveCount(0);
  await form.getByLabel("Aksi", { exact: true }).selectOption("gold_sell");
  await expectDraft(form, accountId, "Jual");
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toHaveCount(0);
  await form.getByRole("button", { name: "Simpan penjualan" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  const rows = (await readStores(page)).transactions;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    kind: "gold_sell",
    amount: 800000,
    gold: { brand: "ANTAM", weightUnits: 4000, pricePerGram: 2000000 },
  });
});

test("keeps a switched action draft across privacy, theme, and profile snapshot changes", async ({
  page,
  context,
}) => {
  await setup(page);
  const form = await openAction(page, "Beli");
  await leftAction(page, "Jual");
  await expect(form.getByLabel("Aksi", { exact: true })).toHaveValue(
    "gold_sell",
  );
  const accountId = await fillDraft(page, form);
  await expectDraft(form, accountId, "Jual");

  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(
    page.getByText("Tampilkan nominal untuk mengisi transaksi emas."),
  ).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expectDraft(form, accountId, "Jual");

  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/pengaturan");
  await other.getByLabel("Tema").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expectDraft(form, accountId, "Jual");

  await other.goto("/emas");
  const otherForm = await openAction(other, "Beli");
  await otherForm.getByLabel("Berat (gram)").fill("0,1");
  await otherForm.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await otherForm.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(other).toHaveURL(/\/emas$/);
  await expect(form.getByText(/Saldo ANTAM saat ini:/)).toContainText(
    "1,1000 g",
  );
  await expectDraft(form, accountId, "Jual");
  await expect(
    page.getByRole("dialog", { name: "Buang perubahan?" }),
  ).toHaveCount(0);
  expect((await readStores(page)).transactions).toHaveLength(1);
});

for (const viewport of desktopViewports) {
  test(`preserves filters, scroll, focus, and notice after an action switch save at ${viewport.width}px`, async ({
    page,
  }) => {
    await setup(page, viewport);
    const firstForm = await openAction(page, "Beli");
    await firstForm.getByLabel("Berat (gram)").fill("0,1");
    await firstForm
      .getByLabel("Harga saat transaksi (Rp/gram)")
      .fill("2000000");
    await firstForm.getByRole("button", { name: "Simpan pembelian" }).click();
    await expect(page).toHaveURL(/\/emas$/);
    const history = page.getByRole("region", { name: "Riwayat emas" });
    const brandFilter = history.getByLabel("Filter merek");
    const actionFilter = history.getByLabel("Filter aksi");
    await brandFilter.selectOption("ANTAM");
    await actionFilter.selectOption("gold_buy");
    const scroll = await page.evaluate(() => {
      const max = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      window.scrollTo(0, Math.min(150, max));
      return window.scrollY;
    });
    const sell = page.getByRole("link", { name: "Jual emas", exact: true });
    await sell.evaluate((element: HTMLAnchorElement) => element.click());
    await expect(page).toHaveURL(/\/emas\/baru\?aksi=jual$/);
    await page.getByRole("link", { name: "Beli emas", exact: true }).click();
    await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
    const switched = formRegion(page);
    await expect(switched.getByLabel("Aksi", { exact: true })).toHaveValue(
      "gold_buy",
    );
    await switched.getByLabel("Berat (gram)").fill("0,25");
    await switched.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
    await switched.getByRole("button", { name: "Simpan pembelian" }).click();
    await expect(page).toHaveURL(/\/emas$/);
    await expect(page.getByText("Transaksi emas tersimpan.")).toBeVisible();
    await expect(brandFilter).toHaveValue("ANTAM");
    await expect(actionFilter).toHaveValue("gold_buy");
    await expect(
      page.getByRole("link", { name: "Beli emas", exact: true }),
    ).toBeFocused();
    expect(
      Math.abs((await page.evaluate(() => window.scrollY)) - scroll),
    ).toBeLessThanOrEqual(2);
  });
}

test("keeps the Beranda origin when switching action from a Tambah-originated form", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Tanggal mulai pembukuan").fill("2026-12-01");
  await page.getByLabel("Saldo awal (Rp)").fill("5000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("link", { name: "Lihat emas" }).click();
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  const editor = page.getByRole("region", { name: "Catat saldo awal" });
  await editor.getByLabel("Merek", { exact: true }).selectOption("ANTAM");
  await editor.getByLabel("Berat (gram)").fill("1");
  await editor.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Saldo awal emas tersimpan",
  );
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("gold");
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
  await page.getByRole("link", { name: "Jual emas", exact: true }).click();
  const form = formRegion(page);
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=jual$/);
  await expect(form.getByLabel("Aksi", { exact: true })).toHaveValue(
    "gold_sell",
  );
  await form.getByLabel("Berat (gram)").fill("0,25");
  await form.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await form.getByRole("button", { name: "Simpan penjualan" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "Beranda", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Transaksi emas tersimpan.")).toBeVisible();
  const rows = (await readStores(page)).transactions;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ kind: "gold_sell", amount: 500000 });

  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("gold");
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  await page.getByRole("link", { name: "Jual emas", exact: true }).click();
  const cancelForm = formRegion(page);
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=jual$/);
  await cancelForm.getByRole("link", { name: "Kembali", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "Beranda", level: 1 }),
  ).toBeVisible();
  expect((await readStores(page)).transactions).toHaveLength(1);
});

test("clears validation errors and stale-preview review state when discarding on action switch", async ({
  page,
}) => {
  await setup(page);
  const form = await openAction(page, "Beli");
  await form.getByLabel("Berat (gram)").fill("0,00001");
  await form.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await form.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(form.getByRole("alert")).toContainText("empat desimal");
  await leftAction(page, "Jual");
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(form.getByLabel("Berat (gram)")).toHaveValue("0,00001");
  await expect(form.getByRole("alert")).toContainText("empat desimal");
  await leftAction(page, "Jual");
  await dialog.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=jual$/);
  await expectCleanDraft(formRegion(page), "Jual");
  await expect(formRegion(page).getByLabel("Berat (gram)")).toHaveValue("");

  await leftAction(page, "Beli");
  const buyForm = formRegion(page);
  await expect(buyForm.getByLabel("Aksi", { exact: true })).toHaveValue(
    "gold_buy",
  );
  await buyForm.getByLabel("Berat (gram)").fill("1");
  await buyForm.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await page.evaluate(async () => {
    const request = indexedDB.open("kasflow");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const account = await new Promise<{ id: string }>((resolve, reject) => {
      const req = db.transaction("accounts").objectStore("accounts").getAll();
      req.onsuccess = () => resolve(req.result[0] as { id: string });
      req.onerror = () => reject(req.error);
    });
    const now = new Date().toISOString();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("transactions", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.objectStore("transactions").put({
        id: crypto.randomUUID(),
        kind: "gold_buy",
        accountId: account.id,
        amount: 2000000,
        date: "2026-12-16",
        title: "Beli emas ANTAM",
        notes: null,
        gold: { brand: "ANTAM", weightUnits: 10000, pricePerGram: 2000000 },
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
    document.querySelector("form")?.requestSubmit();
  });
  const review = page.getByRole("dialog", {
    name: "Saldo berubah sejak pratinjau",
  });
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Batal" }).click();
  await expect(review).toHaveCount(0);
  await expect(
    buyForm.getByText("Pratinjau terbaru dari data tersimpan."),
  ).toBeVisible();
  await leftAction(page, "Jual");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=jual$/);
  const clean = formRegion(page);
  await expectCleanDraft(clean, "Jual");
  await expect(
    clean.getByText("Pratinjau terbaru dari data tersimpan."),
  ).toHaveCount(0);
  await expect(clean.getByText("Rekening ini sudah diarsipkan.")).toHaveCount(
    0,
  );
  expect((await readStores(page)).transactions).toHaveLength(1);

  await clean.getByLabel("Berat (gram)").fill("0,25");
  await clean.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await clean.getByRole("button", { name: "Simpan penjualan" }).click();
  const saleReview = page.getByRole("dialog", {
    name: "Saldo berubah sejak pratinjau",
  });
  await expect(saleReview).toBeVisible();
  await expect(saleReview).toContainText("Sebelum Rp3.000.000");
  await expect(saleReview).toContainText("Setelah Rp3.500.000");
  await saleReview
    .getByRole("button", { name: "Simpan dengan dampak terbaru" })
    .click();
  await expect(page).toHaveURL(/\/emas$/);
  const rows = (await readStores(page)).transactions;
  expect(rows.map((row) => row.kind).sort()).toEqual(["gold_buy", "gold_sell"]);
  expect(rows).toHaveLength(2);
});
