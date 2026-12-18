import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-16T03:00:00.000Z");

async function setup(page: Page) {
  await page.clock.install({ time: instant });
  await page.goto("/mulai");
  await page.getByLabel("Saldo awal (Rp)").fill("2000000");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await page.getByRole("link", { name: "Lihat emas" }).click();
}

async function buyExactBalance(page: Page) {
  await page.getByRole("link", { name: "Beli emas", exact: true }).click();
  await page.getByLabel("Berat (gram)").fill("1");
  await page.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await page.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(page).toHaveURL(/\/emas$/);
}

async function archiveAccount(page: Page) {
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  await page.getByRole("button", { name: "Arsipkan Tunai" }).click();
  await page.getByRole("button", { name: "Konfirmasi arsip" }).click();
  await expect(page.getByText("Rekening diarsipkan.")).toBeVisible();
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

test("hides invalid actions for archived accounts in Emas, Riwayat, and direct editor URLs", async ({
  page,
}) => {
  await setup(page);
  await buyExactBalance(page);
  const before = await readState(page);
  const rowId = before.transactions[0]!.id as string;
  await archiveAccount(page);
  const archivedState = await readState(page);

  await page.goto("/emas");
  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  const detail = page.getByRole("region", { name: "Rincian transaksi emas" });
  await expect(detail).toContainText("Beli emas ANTAM");
  await expect(detail).toContainText("1,0000 g");
  await expect(detail).toContainText("Tunai (arsip)");
  await expect(detail.getByText(/sudah diarsipkan/)).toContainText(
    "Transaksi tetap dapat dilihat di riwayat",
  );
  await expect(
    detail.getByRole("link", { name: "Ubah transaksi emas" }),
  ).toHaveCount(0);
  await expect(
    detail.getByRole("button", { name: "Hapus transaksi emas" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(detail).not.toContainText("2.000.000");
  await expect(detail).not.toContainText("1,0000");
  await expect(detail.getByText("Berat disembunyikan")).toBeAttached();
  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(detail).toContainText("1,0000 g");

  await page.goto(`/emas/${rowId}/ubah`);
  await expect(page.getByRole("alert").first()).toContainText(
    "sudah diarsipkan",
  );
  const form = page.getByRole("region", { name: "Form transaksi emas" });
  await expect(form.getByLabel("Berat (gram)")).toHaveValue("1,0000");
  await expect(form.getByLabel("Berat (gram)")).toBeDisabled();
  await expect(
    form.getByRole("button", { name: "Tinjau perubahan" }),
  ).toBeDisabled();
  await form.locator("form").evaluate((element: HTMLFormElement) => {
    element.requestSubmit();
  });
  await expect(form.getByText(/Rekening ini sudah diarsipkan/)).toBeVisible();
  expect(await readState(page)).toEqual(archivedState);

  await page.goto("/riwayat");
  const list = page.getByRole("region", { name: "Daftar transaksi" });
  await list.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  const historyDetail = page.getByRole("region", {
    name: "Rincian transaksi emas",
  });
  await expect(historyDetail.getByText(/sudah diarsipkan/)).toBeVisible();
  await expect(
    historyDetail.getByRole("link", { name: "Ubah transaksi emas" }),
  ).toHaveCount(0);
  await expect(
    historyDetail.getByRole("button", { name: "Hapus transaksi emas" }),
  ).toHaveCount(0);

  await page.goto(`/riwayat/${rowId}/ubah`);
  await expect(page.getByRole("alert").first()).toContainText(
    "sudah diarsipkan",
  );
  const historyForm = page.getByRole("region", {
    name: "Form transaksi emas",
  });
  await expect(
    historyForm.getByRole("button", { name: "Tinjau perubahan" }),
  ).toBeDisabled();
  expect(await readState(page)).toEqual(archivedState);
});

test("keeps an open draft and rejects saving when the account is archived in another tab", async ({
  page,
  context,
}) => {
  await setup(page);
  await buyExactBalance(page);
  const before = await readState(page);
  const rowId = before.transactions[0]!.id as string;
  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Beli emas ANTAM/ }).click();
  await page
    .getByRole("region", { name: "Rincian transaksi emas" })
    .getByRole("link", { name: "Ubah transaksi emas" })
    .click();
  const form = page.getByRole("region", { name: "Form transaksi emas" });
  const weight = form.getByLabel("Berat (gram)");
  await weight.fill("0,5");

  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/pengaturan");
  await other.getByRole("button", { name: "Arsipkan Tunai" }).click();
  await other.getByRole("button", { name: "Konfirmasi arsip" }).click();
  await expect(other.getByText("Rekening diarsipkan.")).toBeVisible();

  await expect(form.getByText(/sudah diarsipkan/)).toBeVisible();
  await expect(weight).toHaveValue("0,5");
  await expect(weight).toBeDisabled();
  await expect(
    form.getByRole("button", { name: "Tinjau perubahan" }),
  ).toBeDisabled();
  expect((await readState(page)).transactions).toEqual(before.transactions);

  await form.getByRole("link", { name: "Kembali", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Buang perubahan?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(weight).toHaveValue("0,5");
  await form.getByRole("link", { name: "Kembali", exact: true }).click();
  await dialog.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(new RegExp(`/emas/${rowId}$`));
  const after = await readState(page);
  expect(after.transactions).toEqual(before.transactions);
  expect(after.accounts[0]).toMatchObject({ archivedAt: expect.any(String) });
});
