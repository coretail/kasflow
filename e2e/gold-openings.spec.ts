import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function setup(page: Page) {
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)").fill("2000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();
}

async function createOpening(
  page: Page,
  brand: string,
  weight: string,
  cost = "",
) {
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  await page.getByLabel("Merek", { exact: true }).selectOption(brand);
  await page.getByLabel("Berat (gram)").fill(weight);
  if (cost) await page.getByLabel("Total modal awal (opsional)").fill(cost);
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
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

test("records custom and built-in openings, directs duplicates and preserves cash", async ({
  page,
}) => {
  await setup(page);
  const before = await readStores(page);
  await createOpening(page, "ANTAM", "1,25");
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  await page.getByLabel("Merek", { exact: true }).selectOption("Lainnya");
  await page.getByLabel("Nama merek").fill("  logam  nusantara ");
  await page.getByLabel("Berat (gram)").fill("0.1250");
  await page.getByLabel("Total modal awal (opsional)").fill("300000");
  await expect(page.getByLabel("Total modal awal (opsional)")).toHaveValue(
    "300.000",
  );
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText("tersimpan");
  const after = await readStores(page);
  expect(after.transactions).toEqual(before.transactions);
  expect(after.accounts).toEqual(before.accounts);
  expect(after.openings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        brand: "ANTAM",
        weightUnits: 12500,
        openingCost: null,
      }),
      expect.objectContaining({
        brand: "Logam Nusantara",
        weightUnits: 1250,
        openingCost: 300000,
      }),
    ]),
  );
  await page.reload();
  await expect(
    page.locator("#gold-openings").getByText("Rp300.000"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  await page.getByLabel("Merek", { exact: true }).selectOption("Lainnya");
  await page.getByLabel("Nama merek").fill(" LOGAM nusantara ");
  await page.getByLabel("Berat (gram)").fill("9");
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("alert")).toContainText("sudah ada");
  await page
    .getByRole("button", { name: /Buka saldo awal Logam Nusantara/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Koreksi saldo awal Logam Nusantara" }),
  ).toBeFocused();
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("0,1250");
});

test("completes cost, previews changes, cancels deletion and hides private values", async ({
  page,
}) => {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await page.getByRole("button", { name: "Lengkapi modal awal ANTAM" }).click();
  await page.getByLabel("Total modal awal (opsional)").fill("1500000");
  await page.getByRole("button", { name: "Tinjau koreksi" }).click();
  await expect(page.getByText("Konfirmasi dampak koreksi")).toBeVisible();
  await expect(
    page.getByText("Saldo awal emas tidak mengubah kas."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(
    page.locator("#gold-openings").getByText("Rp1.500.000"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Hapus saldo awal ANTAM" }).click();
  const dialog = page.getByRole("dialog", { name: "Hapus saldo awal ANTAM?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(
    page.locator("#gold-openings").getByText("Rp1.500.000"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Koreksi saldo awal ANTAM" }).click();
  await page.getByLabel("Berat (gram)").fill("2.5");
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.getByLabel("Berat (gram)")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("1.500.000");
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("2.5");
});

test("rejects a stale edit across tabs and keeps its draft", async ({
  page,
  context,
}) => {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/emas");
  await page.getByRole("button", { name: "Koreksi saldo awal ANTAM" }).click();
  await page.getByLabel("Berat (gram)").fill("3");
  await other.getByRole("button", { name: "Koreksi saldo awal ANTAM" }).click();
  await other.getByLabel("Berat (gram)").fill("2");
  await other.getByRole("button", { name: "Tinjau koreksi" }).click();
  await other.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(page.getByText("2,0000 g").first()).toBeVisible();
  await page.getByRole("button", { name: "Tinjau koreksi" }).click();
  await expect(page.getByRole("alert")).toContainText("Data sudah berubah");
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("3");
  expect((await readStores(page)).openings).toEqual([
    expect.objectContaining({
      brand: "ANTAM",
      weightUnits: 20000,
      revision: 2,
    }),
  ]);
  await page.getByRole("button", { name: "Muat ulang saldo awal" }).click();
  const reload = page.getByRole("dialog", { name: "Muat ulang saldo awal?" });
  await reload.getByRole("button", { name: "Batal" }).click();
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("3");
  await page.getByRole("button", { name: "Muat ulang saldo awal" }).click();
  await reload.getByRole("button", { name: "Muat ulang", exact: true }).click();
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("2,0000");
});

test("rejects invalid weight and cost without losing the draft", async ({
  page,
}) => {
  await setup(page);
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  await page.getByLabel("Berat (gram)").fill("0,00001");
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("alert")).toContainText("empat desimal");
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("0,00001");
  await expect(page.getByLabel("Berat (gram)")).toBeFocused();
  await page.getByLabel("Berat (gram)").fill("1");
  await page.getByLabel("Total modal awal (opsional)").fill("0");
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("alert")).toContainText("Rupiah positif");
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("1");
  await expect(page.getByLabel("Total modal awal (opsional)")).toBeFocused();
  expect((await readStores(page)).openings).toHaveLength(0);
});

test("restores focus to an invalid custom brand and keeps the draft", async ({
  page,
}) => {
  await setup(page);
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  await page.getByLabel("Merek", { exact: true }).selectOption("Lainnya");
  const custom = page.getByLabel("Nama merek");
  await custom.fill("  ");
  await page.getByLabel("Berat (gram)").fill("1");
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("alert")).toContainText("Isi nama merek.");
  await expect(custom).toBeFocused();
  await expect(custom).toHaveValue("  ");
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("1");
  expect((await readStores(page)).openings).toHaveLength(0);
});

test("rejects corrections and deletion that would make historical stock negative", async ({
  page,
}) => {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await page.addScriptTag({ path: "node_modules/dexie/dist/dexie.js" });
  await page.evaluate(async () => {
    const Dexie = (
      window as unknown as {
        Dexie: new (name: string) => {
          open(): Promise<void>;
          table(name: string): {
            toArray(): Promise<Array<{ id: string }>>;
            add(value: object): Promise<unknown>;
          };
          close(): void;
        };
      }
    ).Dexie;
    const db = new Dexie("kasflow");
    await db.open();
    const account = (await db.table("accounts").toArray())[0]!;
    const now = new Date().toISOString();
    await db.table("transactions").add({
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      revision: 1,
      kind: "gold_sell",
      accountId: account.id,
      categoryId: null,
      destinationId: null,
      liabilityId: null,
      amount: 1000000,
      fee: 0,
      date: "2026-12-16",
      title: "Jual emas ANTAM",
      notes: null,
      gold: { brand: "ANTAM", weightUnits: 5000, pricePerGram: 2000000 },
    });
    db.close();
  });
  await expect(page.getByText("0,5000 g").first()).toBeVisible();
  await page.getByRole("button", { name: "Hapus saldo awal ANTAM" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "ANTAM tidak cukup pada 2026-12-16",
  );
  await page.getByRole("button", { name: "Koreksi saldo awal ANTAM" }).click();
  await page.getByLabel("Berat (gram)").fill("0,1");
  await page.getByRole("button", { name: "Tinjau koreksi" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "ANTAM tidak cukup pada 2026-12-16",
  );
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("0,1");
  expect((await readStores(page)).openings).toEqual([
    expect.objectContaining({ brand: "ANTAM", weightUnits: 10000 }),
  ]);
});

test("deletes an opening only after confirmation", async ({ page }) => {
  await setup(page);
  await createOpening(page, "UBS", "0.5", "700000");
  await page.getByRole("button", { name: "Hapus saldo awal UBS" }).click();
  const dialog = page.getByRole("dialog", { name: "Hapus saldo awal UBS?" });
  await dialog.getByRole("button", { name: "Hapus saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText("dihapus");
  expect((await readStores(page)).openings).toEqual([]);
  await page.reload();
  await expect(page.getByText("Sudah punya emas?")).toBeVisible();
});

test("keeps a failed opening draft and validation across privacy toggles", async ({
  page,
}) => {
  await setup(page);
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  const weight = page.getByLabel("Berat (gram)");
  await weight.fill("0,00001");
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("alert")).toContainText("empat desimal");
  await expect(weight).toBeFocused();
  expect((await readStores(page)).openings).toHaveLength(0);

  const privacy = page.getByRole("button", { name: "Sembunyikan nominal" });
  await privacy.click();
  await expect(weight).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("0,00001");
  await privacy.click();
  await expect(weight).toHaveValue("0,00001");
  await expect(page.getByRole("alert")).toContainText("empat desimal");
  await expect(weight).not.toBeFocused();

  await weight.fill("1");
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText("tersimpan");
  expect((await readStores(page)).openings).toHaveLength(1);
});
