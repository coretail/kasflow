import { expect, test, type Locator, type Page } from "@playwright/test";

async function setupProfile(page: Page, openingBalance = "1000000") {
  await page.goto("/mulai");
  await page
    .getByLabel("Saldo awal (Rp)", { exact: true })
    .fill(openingBalance);
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
}

async function openExpenseForm(page: Page) {
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  const amount = page.getByLabel("Nominal", { exact: true });
  await expect(amount).toBeVisible();
  await page.getByLabel("Kategori", { exact: true }).selectOption({
    label: "Belanja",
  });
  await page.getByLabel("Judul", { exact: true }).fill("Belanja uji nominal");
  await expect(page.getByLabel("Judul", { exact: true })).toHaveValue(
    "Belanja uji nominal",
  );
  return amount;
}

/**
 * Replaces the whole field value and dispatches a plain `input` Event
 * without InputEvent metadata (no inputType/data), simulating browsers
 * or automation that do not report how the edit happened.
 */
async function replaceWithoutMetadata(locator: Locator, value: string) {
  await locator.evaluate((input: HTMLInputElement, next: string) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, next);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

async function setCaret(locator: Locator, caret: number) {
  await locator.evaluate((input: HTMLInputElement, position: number) => {
    input.focus();
    input.setSelectionRange(position, position);
  }, caret);
}

function caretOf(locator: Locator) {
  return locator.evaluate((input: HTMLInputElement) => input.selectionStart);
}

async function selectRange(locator: Locator, start: number, end: number) {
  await locator.evaluate(
    async (input: HTMLInputElement, range: { start: number; end: number }) => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      input.focus();
      input.setSelectionRange(range.start, range.end);
    },
    { start, end },
  );
}

function selectionOf(locator: Locator) {
  return locator.evaluate((input: HTMLInputElement) => ({
    start: input.selectionStart,
    end: input.selectionEnd,
  }));
}

async function discardAndAssertBalance(page: Page, balance: string) {
  await page.getByRole("link", { name: "Kembali", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Buang perubahan?" })
    .getByRole("button", { name: "Buang perubahan" })
    .click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText(balance);
}

test("preserves a fraction typed digit by digit and refuses to save it", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.pressSequentially("12.50", { delay: 25 });
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await expect(page.getByLabel("Judul", { exact: true })).toHaveValue(
    "Belanja uji nominal",
  );
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Buang perubahan?" })
    .getByRole("button", { name: "Buang perubahan" })
    .click();
  await expect(page.getByText("Belum ada transaksi.")).toBeVisible();
});

test("preserves a pasted fraction, then accepts grouped digits typed or filled", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");

  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");

  await page.getByRole("link", { name: "Tambah catatan" }).click();
  const typed = page.getByLabel("Nominal", { exact: true });
  await typed.pressSequentially("12500");
  await expect(typed).toHaveValue("12.500");
});

test("rejects a fractional transfer fee typed by digit but accepts a zero fee", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Tujuan sintetis");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("transfer");
  await page.getByLabel("Nominal", { exact: true }).fill("500000");
  await page.getByLabel("Judul").fill("Transfer uji nominal");
  await page
    .getByLabel("Rekening tujuan")
    .selectOption({ label: "Tujuan sintetis" });
  const fee = page.getByLabel("Biaya transfer (opsional)", { exact: true });
  await fee.pressSequentially("12.50", { delay: 25 });
  await expect(fee).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("biaya Rupiah");
  await expect(fee).toHaveValue("12.50");
  await fee.fill("0");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
});

test("preserves a fractional opening balance while accepting a negative one", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Dompet uji");
  const amount = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await amount.click();
  await page.keyboard.press("Control+A");
  await amount.pressSequentially("12.50", { delay: 25 });
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await expect(amount).toBeFocused();
  await amount.fill("-12500");
  await expect(
    page.getByText("Saldo awal negatif. Anda tetap bisa menyimpan."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
});

test("rejects a shorter fractional replacement sent without input metadata", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("1000000");
  await expect(amount).toHaveValue("1.000.000");
  // Replace the longer grouped amount with a shorter fraction through a
  // plain input event that carries no inputType/data metadata.
  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await discardAndAssertBalance(page, "Rp1.000.000");
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Belanja uji nominal/ }),
  ).toHaveCount(0);
  // A valid replacement without metadata is still grouped and saves.
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  const retry = page.getByLabel("Nominal", { exact: true });
  await replaceWithoutMetadata(retry, "1250");
  await expect(retry).toHaveValue("1.250");
  await page.getByLabel("Judul", { exact: true }).fill("Belanja uji nominal");
  await page
    .getByLabel("Kategori", { exact: true })
    .selectOption({ label: "Belanja" });
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");
});

test("preserves a fraction pasted from the clipboard over a valid amount", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("1000000");
  await expect(amount).toHaveValue("1.000.000");
  await page.evaluate(() => navigator.clipboard.writeText("12.50"));
  await amount.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Control+V");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await discardAndAssertBalance(page, "Rp1.000.000");
});

test("Delete and Backspace do not trap on the amount separator", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");

  await setCaret(amount, 1); // 1|.250
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("150");
  await expect.poll(() => caretOf(amount)).toBe(1);
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("10");
  await expect.poll(() => caretOf(amount)).toBe(1);
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("1");
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("1");

  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");
  await setCaret(amount, 2); // 1.|250
  await page.keyboard.press("Backspace");
  await expect(amount).toHaveValue("250");
  await expect.poll(() => caretOf(amount)).toBe(0);
  await page.keyboard.press("Backspace");
  await expect(amount).toHaveValue("250");

  await amount.fill("1250");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");
});

test("Delete and Backspace do not trap on the transfer fee separator", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Tujuan sintetis");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("transfer");
  await page.getByLabel("Nominal", { exact: true }).fill("500000");
  await page.getByLabel("Judul").fill("Transfer uji pemisah");
  await page
    .getByLabel("Rekening tujuan")
    .selectOption({ label: "Tujuan sintetis" });
  const fee = page.getByLabel("Biaya transfer (opsional)", { exact: true });
  await fee.fill("1250");
  await expect(fee).toHaveValue("1.250");
  await setCaret(fee, 1);
  await page.keyboard.press("Delete");
  await expect(fee).toHaveValue("150");
  await expect.poll(() => caretOf(fee)).toBe(1);
  await page.keyboard.press("Delete");
  await expect(fee).toHaveValue("10");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp999.990");
});

test("opening balance survives separator deletion and metadata-free signed replacement", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Dompet uji");
  const amount = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");
  await setCaret(amount, 1); // 1|.250
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("150");
  await expect.poll(() => caretOf(amount)).toBe(1);
  await amount.fill("1250");
  await setCaret(amount, 2); // 1.|250
  await page.keyboard.press("Backspace");
  await expect(amount).toHaveValue("250");

  await replaceWithoutMetadata(amount, "-12.50");
  await expect(amount).toHaveValue("-12.50");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("-12.50");
  await expect(page.getByRole("heading", { name: "Dompet uji" })).toHaveCount(
    0,
  );

  await replaceWithoutMetadata(amount, "-1250");
  await expect(amount).toHaveValue("-1.250");
  await expect(
    page.getByText("Saldo awal negatif. Anda tetap bisa menyimpan."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
  await expect(page.getByText("-Rp1.250", { exact: true })).toBeVisible();
});

test("rejects an ambiguous metadata-free replacement of the amount", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("12500");
  await expect(amount).toHaveValue("12.500");
  // Same final text as deleting the last digit, but delivered as a plain
  // input event with no beforeinput and no InputEvent metadata.
  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await discardAndAssertBalance(page, "Rp1.000.000");
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Belanja uji nominal/ }),
  ).toHaveCount(0);
});

test("rejects an ambiguous metadata-free replacement of an opening balance", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Dompet ambigu");
  const amount = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await amount.fill("12500");
  await expect(amount).toHaveValue("12.500");
  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await expect(
    page.getByRole("heading", { name: "Dompet ambigu" }),
  ).toHaveCount(0);
  await replaceWithoutMetadata(amount, "1250");
  await expect(amount).toHaveValue("1.250");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
  await expect(page.getByText("Rp1.250", { exact: true })).toBeVisible();
});

test("deleting only the selected separator keeps the amount intact", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");

  await selectRange(amount, 1, 2); // 1[.]250
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 1, end: 2 });
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("1.250");
  await expect.poll(() => caretOf(amount)).toBe(1);

  await selectRange(amount, 1, 2);
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 1, end: 2 });
  await page.keyboard.press("Backspace");
  await expect(amount).toHaveValue("1.250");
  await expect.poll(() => caretOf(amount)).toBe(1);

  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");
});

test("deleting only the selected separator keeps the transfer fee intact", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Tujuan sintetis");
  await page.getByLabel("Saldo awal (Rp)", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("transfer");
  await page.getByLabel("Nominal", { exact: true }).fill("500000");
  await page.getByLabel("Judul").fill("Transfer uji seleksi");
  await page
    .getByLabel("Rekening tujuan")
    .selectOption({ label: "Tujuan sintetis" });
  const fee = page.getByLabel("Biaya transfer (opsional)", { exact: true });
  await fee.fill("1250");
  await expect(fee).toHaveValue("1.250");
  await selectRange(fee, 1, 2);
  await expect.poll(() => selectionOf(fee)).toEqual({ start: 1, end: 2 });
  await page.keyboard.press("Delete");
  await expect(fee).toHaveValue("1.250");
  // A lone caret before the separator still deletes the next digit.
  await setCaret(fee, 1);
  await page.keyboard.press("Delete");
  await expect(fee).toHaveValue("150");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp999.850");
});

test("deleting only the selected separator keeps onboarding and corrected balances intact", async ({
  page,
}) => {
  await page.goto("/mulai");
  const opening = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await opening.fill("1250");
  await expect(opening).toHaveValue("1.250");
  await selectRange(opening, 1, 2);
  await expect.poll(() => selectionOf(opening)).toEqual({ start: 1, end: 2 });
  await page.keyboard.press("Delete");
  await expect(opening).toHaveValue("1.250");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.250");

  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Koreksi saldo awal Tunai" }).click();
  const correction = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await correction.fill("12500");
  await expect(correction).toHaveValue("12.500");
  await selectRange(correction, 2, 3); // 12[.]500
  await expect
    .poll(() => selectionOf(correction))
    .toEqual({
      start: 2,
      end: 3,
    });
  await page.keyboard.press("Backspace");
  await expect(correction).toHaveValue("12.500");
  await page.getByRole("button", { name: "Tinjau koreksi" }).click();
  await expect(
    page.getByRole("heading", { name: "Konfirmasi koreksi saldo awal" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(
    page.getByRole("status").filter({
      hasText: "Koreksi saldo awal tersimpan.",
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp12.500");
});

test("deleting a selection across a separator removes only selected digits", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("12500");
  await expect(amount).toHaveValue("12.500");
  await selectRange(amount, 2, 5); // 12[.50]0
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 2, end: 5 });
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("120");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp999.880");
});
