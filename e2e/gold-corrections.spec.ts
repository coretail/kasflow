import { mkdir } from "node:fs/promises";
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

async function transaction(
  page: Page,
  kind: "Beli" | "Jual",
  weight: string,
  date: string,
) {
  await page.getByRole("link", { name: `${kind} emas`, exact: true }).click();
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

async function addAccount(page: Page) {
  await page.addScriptTag({ path: "node_modules/dexie/dist/dexie.js" });
  await page.evaluate(async () => {
    const Dexie = (
      window as unknown as {
        Dexie: new (name: string) => {
          open(): Promise<void>;
          table(name: string): { add(value: object): Promise<unknown> };
          close(): void;
        };
      }
    ).Dexie;
    const db = new Dexie("kasflow");
    await db.open();
    const now = new Date().toISOString();
    await db.table("accounts").add({
      id: crypto.randomUUID(),
      name: "Bank sintetis",
      openingDate: "2026-12-01",
      openingBalance: 3000000,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    db.close();
  });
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
        date: string;
        accountId: string;
        amount: number;
        gold: { brand: string; weightUnits: number };
      }>
    >((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows;
  });
}

test("AC17 and history: rejects removing a sold purchase and restores filtered focus on Back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await setup(page);
  await transaction(page, "Beli", "1", "2026-12-15");
  await transaction(page, "Jual", "0,75", "2026-12-16");
  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByLabel("Filter aksi").selectOption("gold_buy");
  await expect(
    history.getByRole("link", { name: /Beli emas ANTAM/ }),
  ).toHaveCount(1);
  await expect(
    history.getByRole("link", { name: /Jual emas ANTAM/ }),
  ).toHaveCount(0);
  const buy = history.getByRole("link", { name: /Beli emas ANTAM/ });
  await expect(buy).toContainText("-Rp2.000.000");
  await buy.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  await buy.click();
  const detail = page.getByRole("region", { name: "Rincian transaksi emas" });
  await expect(detail).toContainText("Harga saat transaksi");
  await detail.getByRole("button", { name: "Hapus transaksi emas" }).click();
  await expect(detail.getByRole("alert")).toContainText(
    "ANTAM tidak cukup pada 2026-12-16",
  );
  await page.goBack();
  await expect(history.getByLabel("Filter aksi")).toHaveValue("gold_buy");
  await expect(buy).toBeFocused();
  expect(
    Math.abs((await page.evaluate(() => window.scrollY)) - scroll),
  ).toBeLessThanOrEqual(2);
  const secondScroll = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Kembali ke Emas" }).click();
  await expect(history.getByLabel("Filter aksi")).toHaveValue("gold_buy");
  await expect(buy).toBeFocused();
  expect(
    Math.abs((await page.evaluate(() => window.scrollY)) - secondScroll),
  ).toBeLessThanOrEqual(2);
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  const list = page.getByRole("region", { name: "Daftar transaksi" });
  await expect(list.getByRole("link", { name: /Beli emas ANTAM/ })).toHaveCount(
    1,
  );
  await expect(list.getByRole("link", { name: /Jual emas ANTAM/ })).toHaveCount(
    1,
  );
  await expect(
    list.getByRole("link", { name: /Beli emas ANTAM/ }),
  ).toContainText("-Rp2.000.000");
  await expect(
    list.getByRole("link", { name: /Jual emas ANTAM/ }),
  ).toContainText("+Rp1.500.000");
  await list.getByRole("link", { name: /Jual emas ANTAM/ }).click();
  const sale = page.getByRole("region", { name: "Rincian transaksi emas" });
  await sale.getByRole("link", { name: "Ubah transaksi emas" }).click();
  const editor = page.getByRole("region", { name: "Form transaksi emas" });
  await editor.getByLabel("Tanggal", { exact: true }).fill("2026-12-14");
  await editor.getByRole("button", { name: "Tinjau perubahan" }).click();
  await expect(editor.getByRole("alert")).toContainText(
    "ANTAM tidak cukup pada 2026-12-14",
  );
  await editor.getByRole("link", { name: "Kembali", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Buang perubahan?" })
    .getByRole("button", { name: "Buang perubahan" })
    .click();
  await sale.getByRole("button", { name: "Hapus transaksi emas" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click();
  expect(await readTransactions(page)).toHaveLength(2);
  await sale.getByRole("button", { name: "Hapus transaksi emas" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Hapus transaksi emas" })
    .click();
  await expect(page).toHaveURL(/\/riwayat$/);
  expect(await readTransactions(page)).toHaveLength(1);
  await page.reload();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp0");
  await page.getByRole("link", { name: "Lihat emas" }).click();
  await expect(
    page.getByRole("region", { name: "Kepemilikan emas" }),
  ).toContainText("1,0000 g");
});

test("edits brand, account and date with atomic impact and reconciles after reload", async ({
  page,
}) => {
  await setup(page);
  await addAccount(page);
  await transaction(page, "Beli", "1", "2026-12-16");
  const before = (await readTransactions(page))[0]!;
  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  await page.getByRole("link", { name: "Ubah transaksi emas" }).click();
  const form = page.getByRole("region", { name: "Form transaksi emas" });
  await form.getByLabel("Merek", { exact: true }).selectOption("UBS");
  await form.getByLabel("Berat (gram)").fill("0,5");
  await form
    .getByLabel("Rekening", { exact: true })
    .selectOption({ label: "Bank sintetis" });
  await form.getByLabel("Tanggal", { exact: true }).fill("2026-12-15");
  await form.getByRole("button", { name: "Tinjau perubahan" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Konfirmasi perubahan transaksi emas",
  });
  await expect(confirm).toContainText("Saldo ANTAM");
  await expect(confirm).toContainText("Saldo UBS");
  await expect(confirm).toContainText("Kas Tunai");
  await expect(confirm).toContainText("Kas Bank sintetis");
  await confirm.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByRole("region", { name: "Rincian transaksi emas" }),
  ).toContainText("Beli emas UBS");
  const after = (await readTransactions(page))[0]!;
  expect(after).toMatchObject({
    id: before.id,
    createdAt: before.createdAt,
    revision: before.revision + 1,
    date: "2026-12-15",
    amount: 1000000,
    gold: { brand: "UBS", weightUnits: 5000 },
  });
  expect(after.accountId).not.toBe(before.accountId);
  await page.getByRole("link", { name: "Kembali ke Emas" }).click();
  await page.reload();
  await expect(page.getByText("0,5000 g").first()).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp4.000.000");
});

test("filters gold history by brand and action while showing opening balances without cash flow", async ({
  page,
}) => {
  await setup(page);
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  await page.getByLabel("Berat (gram)").fill("1");
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await transaction(page, "Beli", "0,125", "2026-12-15");
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  await page.getByLabel("Merek", { exact: true }).selectOption("UBS");
  await page.getByLabel("Berat (gram)").fill("0,25");
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page).toHaveURL(/\/emas$/);
  const history = page.getByRole("region", { name: "Riwayat emas" });
  await expect(history.getByText("Saldo awal ANTAM")).toBeVisible();
  await expect(history.getByText(/Tanpa arus kas/)).toBeVisible();
  const ubs = history.getByRole("link", { name: /Beli emas UBS/ });
  await expect(ubs).toContainText("0,2500 g");
  await expect(ubs).toContainText("Harga saat transaksi");
  await expect(ubs).toContainText("-Rp500.000");
  await expect(ubs).toContainText("Tunai");
  await history.getByLabel("Filter merek").selectOption("UBS");
  await expect(ubs).toBeVisible();
  await expect(history.getByText("Saldo awal ANTAM")).toHaveCount(0);
  await history.getByLabel("Filter aksi").selectOption("opening");
  await expect(history.getByText("Tidak ada riwayat emas.")).toBeVisible();
});

test("keeps conflicting drafts across tabs and masks amounts in accessible labels", async ({
  page,
  context,
}) => {
  await setup(page);
  await transaction(page, "Beli", "1", "2026-12-16");
  const row = page
    .getByRole("region", { name: "Riwayat emas" })
    .getByRole("link", { name: /Beli emas ANTAM/ });
  const href = await row.getAttribute("href");
  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto(href!);
  await row.click();
  await page.getByRole("link", { name: "Ubah transaksi emas" }).click();
  await page.getByLabel("Berat (gram)").fill("2");
  await other.getByRole("link", { name: "Ubah transaksi emas" }).click();
  await other.getByLabel("Berat (gram)").fill("1,5");
  await other.getByRole("button", { name: "Tinjau perubahan" }).click();
  await other
    .getByRole("dialog")
    .getByRole("button", { name: "Simpan perubahan" })
    .click();
  await expect(
    other.getByRole("region", { name: "Rincian transaksi emas" }),
  ).toContainText("1,5000 g");
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  await expect(page.getByRole("alert")).toContainText("Data sudah berubah");
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("2");
  await page.getByRole("button", { name: "Muat ulang transaksi" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click();
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("2");
  await page.getByRole("button", { name: "Muat ulang transaksi" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Muat ulang", exact: true })
    .click();
  await expect(page.getByLabel("Berat (gram)")).toHaveValue("1,5000");
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(
    other.getByRole("button", { name: "Sembunyikan nominal" }),
  ).toHaveAttribute("aria-pressed", "true");
  const detail = other.getByRole("region", { name: "Rincian transaksi emas" });
  await expect(detail).not.toContainText("1,5000");
  await expect(detail).not.toContainText("2.000.000");
  await expect(detail.getByText("Berat disembunyikan")).toBeAttached();
  await other.getByRole("link", { name: "Kembali ke Emas" }).click();
  const masked = other
    .getByRole("region", { name: "Riwayat emas" })
    .getByRole("link", { name: /Beli emas ANTAM/ });
  await expect(masked).toHaveAccessibleName(/Nominal disembunyikan/);
  await expect(masked).not.toHaveAccessibleName(/2\.000\.000|1,5000/);
});

test("captures synthetic review screenshots", async ({ page }) => {
  test.skip(
    process.env.KASFLOW_CAPTURE_REVIEW !== "1",
    "Screenshot review is captured explicitly",
  );
  await setup(page);
  await page.getByRole("button", { name: "Catat saldo awal" }).click();
  await page.getByLabel("Berat (gram)").fill("1");
  await page.getByRole("button", { name: "Simpan saldo awal" }).click();
  await transaction(page, "Beli", "0,125", "2026-12-15");
  await transaction(page, "Jual", "0,025", "2026-12-16");
  await mkdir("docs/review/gold-ui", { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "docs/review/gold-ui/emas-hp.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({
    path: "docs/review/gold-ui/emas-desktop.png",
    fullPage: true,
  });
});
