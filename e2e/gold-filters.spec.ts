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

async function transaction(
  page: Page,
  kind: "Beli" | "Jual",
  brand: string,
  weight: string,
  date: string,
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
}

async function watchEmptyState(page: Page) {
  await page.evaluate(() => {
    const view = window as Window & {
      __emptyStateSeen?: boolean;
      __emptyStateObserver?: MutationObserver;
    };
    const check = () => {
      if (document.body.textContent?.includes("Tidak ada riwayat emas.")) {
        view.__emptyStateSeen = true;
      }
    };
    view.__emptyStateObserver?.disconnect();
    view.__emptyStateSeen = false;
    check();
    view.__emptyStateObserver = new MutationObserver(check);
    view.__emptyStateObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

async function emptyStateSeen(page: Page) {
  return page.evaluate(
    () =>
      (window as Window & { __emptyStateSeen?: boolean }).__emptyStateSeen ??
      false,
  );
}

async function openUbsPurchase(page: Page) {
  const history = page.getByRole("region", { name: "Riwayat emas" });
  await history.getByRole("link", { name: /Beli emas UBS/ }).click();
  const detail = page.getByRole("region", { name: "Rincian transaksi emas" });
  await expect(detail).toContainText("Beli emas UBS");
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`resets an unavailable brand after editing the last row at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await setup(page);
    await createOpening(page, "ANTAM", "1");
    await transaction(page, "Beli", "UBS", "0,25", "2026-12-15");

    const history = page.getByRole("region", { name: "Riwayat emas" });
    const brandFilter = history.getByLabel("Filter merek");
    const actionFilter = history.getByLabel("Filter aksi");
    await brandFilter.selectOption("UBS");
    await actionFilter.selectOption("gold_buy");
    await expect(
      history.getByRole("link", { name: /Beli emas UBS/ }),
    ).toBeVisible();
    await expect(history.getByText("Saldo awal ANTAM")).toHaveCount(0);
    await watchEmptyState(page);

    await openUbsPurchase(page);
    await page.getByRole("link", { name: "Ubah transaksi emas" }).click();
    const form = page.getByRole("region", { name: "Form transaksi emas" });
    await form.getByLabel("Merek", { exact: true }).selectOption("ANTAM");
    await form.getByRole("button", { name: "Tinjau perubahan" }).click();
    const confirm = page.getByRole("dialog", {
      name: "Konfirmasi perubahan transaksi emas",
    });
    await confirm.getByRole("button", { name: "Simpan perubahan" }).click();
    await expect(
      page.getByRole("region", { name: "Rincian transaksi emas" }),
    ).toContainText("Beli emas ANTAM");

    if (viewport.width >= 1024) {
      await expect(brandFilter).toHaveValue("");
      await expect(actionFilter).toHaveValue("gold_buy");
      await expect(
        history.getByRole("option", { name: "UBS", exact: true }),
      ).toHaveCount(0);
      await expect(
        history.getByRole("link", { name: /Beli emas ANTAM/ }),
      ).toBeVisible();
      await expect(history.getByText("Saldo awal ANTAM")).toHaveCount(0);
    }

    await page.getByRole("link", { name: "Kembali ke Emas" }).click();
    await expect(page).toHaveURL(/\/emas$/);
    await expect(brandFilter).toHaveValue("");
    await expect(actionFilter).toHaveValue("gold_buy");
    const edited = history.getByRole("link", { name: /Beli emas ANTAM/ });
    await expect(edited).toContainText("0,2500 g");
    await expect(edited).toBeFocused();
    expect(await emptyStateSeen(page)).toBe(false);
  });
}

test("resets a deleted brand on mobile and restores focus to the brand filter", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await transaction(page, "Beli", "ANTAM", "0,125", "2026-12-15");
  await transaction(page, "Beli", "UBS", "0,25", "2026-12-16");

  const history = page.getByRole("region", { name: "Riwayat emas" });
  const brandFilter = history.getByLabel("Filter merek");
  const actionFilter = history.getByLabel("Filter aksi");
  await brandFilter.selectOption("UBS");
  await actionFilter.selectOption("gold_buy");
  await watchEmptyState(page);
  await openUbsPurchase(page);
  await page.getByRole("button", { name: "Hapus transaksi emas" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Hapus transaksi emas" })
    .click();
  await expect(page).toHaveURL(/\/emas$/);

  await expect(brandFilter).toHaveValue("");
  await expect(actionFilter).toHaveValue("gold_buy");
  await expect(
    history.getByRole("option", { name: "UBS", exact: true }),
  ).toHaveCount(0);
  await expect(
    history.getByRole("link", { name: /Beli emas UBS/ }),
  ).toHaveCount(0);
  const remaining = history.getByRole("link", { name: /Beli emas ANTAM/ });
  await expect(remaining).toContainText("0,1250 g");
  await expect(history.getByText("Saldo awal ANTAM")).toHaveCount(0);
  await expect(brandFilter).toBeFocused();
  expect(await emptyStateSeen(page)).toBe(false);
});

test("keeps a zero-balance brand valid when the ledger changes elsewhere", async ({
  page,
  context,
}) => {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await transaction(page, "Beli", "UBS", "0,25", "2026-12-15");
  await transaction(page, "Jual", "UBS", "0,25", "2026-12-16");
  const holdings = page.getByRole("region", { name: "Kepemilikan emas" });
  await expect(holdings.getByText("UBS", { exact: true })).toBeVisible();
  await expect(holdings.getByText("0,0000 g")).toBeVisible();

  const history = page.getByRole("region", { name: "Riwayat emas" });
  const brandFilter = history.getByLabel("Filter merek");
  const actionFilter = history.getByLabel("Filter aksi");
  await brandFilter.selectOption("UBS");
  await actionFilter.selectOption("gold_sell");
  await expect(
    history.getByRole("link", { name: /Jual emas UBS/ }),
  ).toBeVisible();
  await expect(
    history.getByRole("link", { name: /Beli emas UBS/ }),
  ).toHaveCount(0);

  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/emas");
  await other.getByRole("link", { name: "Beli emas", exact: true }).click();
  await other.getByLabel("Berat (gram)").fill("0,1");
  await other.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await other.getByLabel("Tanggal", { exact: true }).fill("2026-12-16");
  await other.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(other).toHaveURL(/\/emas$/);
  await expect(
    other
      .getByRole("region", { name: "Riwayat emas" })
      .getByRole("link", { name: /Beli emas ANTAM/ }),
  ).toBeVisible();

  await expect(brandFilter).toHaveValue("UBS");
  await expect(actionFilter).toHaveValue("gold_sell");
  await expect(
    history.getByRole("link", { name: /Jual emas UBS/ }),
  ).toBeVisible();
  await expect(
    history.getByRole("link", { name: /Beli emas ANTAM/ }),
  ).toHaveCount(0);
});

test("cross-tab brand removal resets only the brand without reactivating it", async ({
  page,
  context,
}) => {
  await setup(page);
  await createOpening(page, "ANTAM", "1");
  await transaction(page, "Beli", "UBS", "0,25", "2026-12-15");
  await transaction(page, "Beli", "ANTAM", "0,125", "2026-12-16");

  const history = page.getByRole("region", { name: "Riwayat emas" });
  const brandFilter = history.getByLabel("Filter merek");
  const actionFilter = history.getByLabel("Filter aksi");
  await brandFilter.selectOption("UBS");
  await actionFilter.selectOption("gold_buy");
  await brandFilter.focus();
  await watchEmptyState(page);

  const other = await context.newPage();
  await other.clock.install({ time: instant });
  await other.goto("/emas");
  await expect(
    other
      .getByRole("region", { name: "Riwayat emas" })
      .getByRole("link", { name: /Beli emas UBS/ }),
  ).toBeVisible();
  await openUbsPurchase(other);
  await other.getByRole("link", { name: "Ubah transaksi emas" }).click();
  const form = other.getByRole("region", { name: "Form transaksi emas" });
  await form.getByLabel("Merek", { exact: true }).selectOption("ANTAM");
  await form.getByRole("button", { name: "Tinjau perubahan" }).click();
  await other
    .getByRole("dialog", { name: "Konfirmasi perubahan transaksi emas" })
    .getByRole("button", { name: "Simpan perubahan" })
    .click();
  await expect(
    other.getByRole("region", { name: "Rincian transaksi emas" }),
  ).toContainText("Beli emas ANTAM");

  await expect(brandFilter).toHaveValue("");
  await expect(actionFilter).toHaveValue("gold_buy");
  await expect(
    history.getByRole("option", { name: "UBS", exact: true }),
  ).toHaveCount(0);
  await expect(
    history.getByRole("link", { name: /Beli emas ANTAM/ }),
  ).toHaveCount(2);
  await expect(brandFilter).toBeFocused();
  expect(await emptyStateSeen(page)).toBe(false);

  await other.getByRole("link", { name: "Kembali ke Emas" }).click();
  await other.getByRole("link", { name: "Beli emas", exact: true }).click();
  await other.getByLabel("Merek", { exact: true }).selectOption("UBS");
  await other.getByLabel("Berat (gram)").fill("0,3");
  await other.getByLabel("Harga saat transaksi (Rp/gram)").fill("2000000");
  await other.getByLabel("Tanggal", { exact: true }).fill("2026-12-16");
  await other.getByRole("button", { name: "Simpan pembelian" }).click();
  await expect(other).toHaveURL(/\/emas$/);

  await expect(
    history.getByRole("option", { name: "UBS", exact: true }),
  ).toHaveCount(1);
  await expect(brandFilter).toHaveValue("");
  await expect(actionFilter).toHaveValue("gold_buy");
  await expect(
    history.getByRole("link", { name: /Beli emas ANTAM/ }),
  ).toHaveCount(2);
  await expect(
    history.getByRole("link", { name: /Beli emas UBS/ }),
  ).toHaveCount(1);
});
