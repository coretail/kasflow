import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function profile(page: Page) {
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("2000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function addOpening(page: Page, brand: string, weightUnits: number) {
  await page.addScriptTag({ path: "node_modules/dexie/dist/dexie.js" });
  await page.evaluate(
    async ({ brand, weightUnits }) => {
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
      await db.table("goldOpenings").add({
        id: crypto.randomUUID(),
        brand,
        weightUnits,
        openingCost: null,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      });
      db.close();
    },
    { brand, weightUnits },
  );
}

test("shows reactive holdings across tabs and masks weight on both pages", async ({
  page,
  context,
}) => {
  await profile(page);
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  await page.getByLabel("Tema", { exact: true }).selectOption("dark");
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const holdings = page.getByRole("region", { name: "Kepemilikan emas" });
  await expect(holdings).toContainText("Sudah punya emas?");
  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/");
  await addOpening(other, "ANTAM", 11000);
  await expect(holdings).toContainText("1,1000 g");
  await expect(holdings).toContainText("ANTAM");
  await addOpening(other, "UBS", 2500);
  await expect(holdings).toContainText("1,3500 g");
  await expect(holdings).toContainText("0,2500 g");
  await expect(holdings).toContainText("UBS");
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(holdings).not.toContainText("1,1000");
  await expect(holdings).not.toContainText("1,3500");
  await expect(holdings.getByText("Berat disembunyikan")).toHaveCount(6);
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  const card = page.getByRole("region", { name: "Tabungan emas" });
  await expect(card).not.toContainText("1,3500");
  await expect(card.getByText("Berat disembunyikan")).toBeAttached();
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(card).toContainText("1,3500 g");
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`gold navigation and long weights fit at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await profile(page);
    await addOpening(page, "ANTAM", Number.MAX_SAFE_INTEGER);
    await page.reload();
    await page.getByRole("link", { name: "Lihat emas" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await expect(
      page.getByRole("region", { name: "Kepemilikan emas" }),
    ).toContainText("900719925474,0991 g");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    const nav = page.getByRole("navigation", { name: "Navigasi utama" });
    await expect(nav.getByRole("link")).toHaveCount(width < 1024 ? 5 : 6);
  });
}

test("Tambah offers Emas and protects a dirty draft", async ({ page }) => {
  await profile(page);
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Nominal", { exact: true }).fill("1000");
  await page.getByLabel("Jenis transaksi").selectOption("gold");
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(page.getByLabel("Nominal", { exact: true })).toHaveValue(
    "1.000",
  );
  await page.getByLabel("Jenis transaksi").selectOption("gold");
  await dialog.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(/\/emas\/baru\?aksi=beli$/);
});
