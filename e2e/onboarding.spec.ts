import { expect, test, type Page } from "@playwright/test";

async function startFirstAccount(page: Page) {
  await page.goto("/");
  await page.getByRole("link", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("heading", { name: "Mulai dari saldo awal" }),
  ).toBeVisible();
  await expect(page.getByLabel("Nama rekening")).toHaveValue("Tunai");
  await expect(page.getByLabel("Saldo awal (Rp)", { exact: true })).toHaveValue(
    "0",
  );
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp0");
}

test("onboards once and keeps added, corrected and archived accounts after reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startFirstAccount(page);
  await page.goto("/mulai");
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByText("Kategori", { exact: true }).click();
  await expect(
    page.getByText("Biaya admin · Sistem", { exact: true }),
  ).toHaveCount(1);
  await expect(page.getByText("Lainnya", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Tunai" })).toHaveCount(1);

  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Dompet sintetis");
  const amount = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await amount.fill("8,50");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(amount).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("8,50");
  await amount.fill("-12500");
  await expect(
    page.getByText("Saldo awal negatif. Anda tetap bisa menyimpan."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByRole("status")).toContainText("Rekening ditambahkan.");
  await expect(
    page.getByText("Arsip tersedia setelah saldo aktual Rp0."),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Koreksi saldo awal Dompet sintetis" })
    .click();
  await amount.fill("25000");
  await page.getByRole("button", { name: "Tinjau koreksi" }).click();
  const preview = page.getByRole("region", {
    name: "Konfirmasi koreksi saldo awal",
  });
  await expect(preview).toContainText("-Rp12.500");
  await expect(preview).toContainText("Rp25.000");
  await page.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Koreksi saldo awal tersimpan.",
  );

  await page
    .getByRole("button", { name: "Arsipkan Tunai", exact: true })
    .click();
  await page.getByRole("button", { name: "Konfirmasi arsip" }).click();
  await expect(page.getByRole("status")).toContainText("Rekening diarsipkan.");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Arsip", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tunai" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Arsipkan Tunai", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText("Rp25.000", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.getByText("Rp25.000", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Koreksi saldo awal Dompet sintetis" }),
  ).toHaveCount(0);
});

test("restores focus to an empty account name after commit", async ({
  page,
}) => {
  await startFirstAccount(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  const name = page.getByLabel("Nama rekening");
  await name.fill("");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByRole("alert")).toContainText("Isi nama rekening.");
  await expect(name).toBeFocused();
});

test("refuses to archive after a second tab adds a posting", async ({
  page,
  context,
}) => {
  await startFirstAccount(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page
    .getByRole("button", { name: "Arsipkan Tunai", exact: true })
    .click();

  const second = await context.newPage();
  await second.goto("/");
  await second.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        // Use a native IndexedDB writer so the first tab keeps the old confirmation open.
        // The flow for recording income is implemented in the next PR.
        const open = indexedDB.open("kasflow");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(
            ["accounts", "categories", "transactions"],
            "readwrite",
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
          const account = tx.objectStore("accounts").getAll();
          const category = tx
            .objectStore("categories")
            .index("kind")
            .get("income");
          category.onsuccess = () => {
            const { id: accountId, openingDate } = account.result[0];
            const time = new Date().toISOString();
            tx.objectStore("transactions").add({
              id: crypto.randomUUID(),
              accountId,
              kind: "income",
              categoryId: category.result.id,
              destinationId: null,
              liabilityId: null,
              gold: null,
              fee: 0,
              amount: 1000,
              title: "Uji dari tab kedua",
              notes: null,
              date: openingDate,
              revision: 1,
              createdAt: time,
              updatedAt: time,
            });
          };
        };
      }),
  );

  await page.getByRole("button", { name: "Konfirmasi arsip" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Rekening hanya dapat diarsipkan jika saldo aktual Rp0.",
  );
  await page.reload();
  await expect(page.getByText("Rp1.000", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Arsip", exact: true }),
  ).toHaveCount(0);
});
