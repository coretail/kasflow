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

async function fillJudul(page: Page, value: string) {
  const title = page.getByLabel("Judul", { exact: true });
  await expect(async () => {
    await title.fill(value);
    await expect(title).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

async function openExpenseForm(page: Page) {
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  const amount = page.getByLabel("Nominal", { exact: true });
  await expect(amount).toBeVisible();
  await page.getByLabel("Kategori", { exact: true }).selectOption({
    label: "Belanja",
  });
  await fillJudul(page, "Belanja uji nominal");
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
  await fillJudul(page, "Transfer uji nominal");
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
  await amount.fill("12,50");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12,50");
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
  await fillJudul(page, "Belanja uji nominal");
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
  await fillJudul(page, "Transfer uji pemisah");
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
  await fillJudul(page, "Transfer uji seleksi");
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

// ---------------------------------------------------------------------------
// Caret-restoration race: a pending animation frame from the last value
// change must never overwrite a selection the user made afterwards.
// Playwright Clock pauses requestAnimationFrame so the frame can only run
// when the test explicitly advances time, after Ctrl+A.

const CLOCK_TIME = new Date("2026-12-15T03:00:00.000Z");

async function installClock(page: Page) {
  await page.clock.install({ time: CLOCK_TIME });
}

async function pauseClock(page: Page) {
  const now = await page.evaluate(() => new Date().toISOString());
  await page.clock.pauseAt(new Date(new Date(now).getTime() + 1_000));
}

test("a pending caret frame cannot collapse Ctrl+A before typing the replacement", async ({
  page,
}) => {
  await installClock(page);
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await pauseClock(page);
  await amount.pressSequentially("1250");
  await expect(amount).toHaveValue("1.250");
  await page.keyboard.press("Control+A");
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 0, end: 5 });
  // Let every pending animation frame run: the selection must survive.
  await page.clock.fastForward(20);
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 0, end: 5 });
  await amount.pressSequentially("99");
  await expect(amount).toHaveValue("99");
  await page.clock.resume();
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp999.901");
});

test("Ctrl+A replacement shapes survive the next animation frame", async ({
  page,
}) => {
  await installClock(page);
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await pauseClock(page);
  const cases = [
    { initial: "1250", typed: "99", expected: "99" },
    { initial: "1250", typed: "0", expected: "0" },
    { initial: "12500", typed: "12500", expected: "12.500" },
    { initial: "1000000", typed: "5000", expected: "5.000" },
    { initial: "1250", typed: "12.50", expected: "12.50" },
    { initial: "12500", typed: "12.50", expected: "12.50" },
  ] as const;
  for (const { initial, typed, expected } of cases) {
    await amount.fill(initial);
    const length = (await amount.inputValue()).length;
    await page.keyboard.press("Control+A");
    await page.clock.fastForward(20);
    await expect
      .poll(() => selectionOf(amount), { message: `${initial} -> ${typed}` })
      .toEqual({ start: 0, end: length });
    await amount.pressSequentially(typed);
    await expect(amount).toHaveValue(expected);
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await expect(amount).toHaveValue("");
  }
  // Ctrl+A + Delete empties the field instead of appending.
  await amount.fill("1250");
  await page.keyboard.press("Control+A");
  await page.clock.fastForward(20);
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("");
});

test("keyboard and mouse selection changes survive pending caret frames", async ({
  page,
}) => {
  await installClock(page);
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await pauseClock(page);
  await amount.pressSequentially("1250");
  await expect(amount).toHaveValue("1.250");

  await page.keyboard.press("Home");
  await page.clock.fastForward(20);
  await expect.poll(() => caretOf(amount)).toBe(0);
  await page.keyboard.press("End");
  await page.clock.fastForward(20);
  await expect.poll(() => caretOf(amount)).toBe(5);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => caretOf(amount)).toBe(4);
  await page.clock.fastForward(20);
  await expect.poll(() => caretOf(amount)).toBe(4);
  await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 3, end: 4 });
  await page.clock.fastForward(20);
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 3, end: 4 });
  await amount.pressSequentially("9");
  await expect(amount).toHaveValue("1.290");

  // Mouse click places a collapsed caret; a later frame must not move it.
  const box = await amount.boundingBox();
  if (!box) throw new Error("Nominal input needs a bounding box");
  await page.mouse.click(box.x + 6, box.y + box.height / 2);
  const afterClick = await selectionOf(amount);
  expect(afterClick.start).toBe(afterClick.end);
  await page.clock.fastForward(20);
  await expect.poll(() => selectionOf(amount)).toEqual(afterClick);
});

test("caret frames never override later selection in income and transfer fee forms", async ({
  page,
}) => {
  await installClock(page);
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

  // Income nominal.
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("income");
  await fillJudul(page, "Gaji uji caret");
  await page
    .getByLabel("Kategori", { exact: true })
    .selectOption({ label: "Gaji" });
  const incomeAmount = page.getByLabel("Nominal", { exact: true });
  await pauseClock(page);
  await incomeAmount.pressSequentially("1250");
  await page.keyboard.press("Control+A");
  await page.clock.fastForward(20);
  await incomeAmount.pressSequentially("99");
  await expect(incomeAmount).toHaveValue("99");
  await page.clock.resume();
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.099");

  // Transfer fee.
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("transfer");
  await page.getByLabel("Nominal", { exact: true }).fill("500000");
  await fillJudul(page, "Transfer uji caret");
  await page
    .getByLabel("Rekening tujuan")
    .selectOption({ label: "Tujuan sintetis" });
  const fee = page.getByLabel("Biaya transfer (opsional)", { exact: true });
  await pauseClock(page);
  await fee.pressSequentially("1250");
  await expect(fee).toHaveValue("1.250");
  await page.keyboard.press("Control+A");
  await page.clock.fastForward(20);
  await expect.poll(() => selectionOf(fee)).toEqual({ start: 0, end: 5 });
  await fee.pressSequentially("99");
  await expect(fee).toHaveValue("99");
  await page.clock.resume();
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
});

test("caret frames never override later selection in account and edit forms", async ({
  page,
}) => {
  await installClock(page);
  await setupProfile(page);

  // Tambah rekening (AccountForm): replace the initial 0 via Ctrl+A spans
  // of typing separated by frames. The clock pauses only after the first
  // amount is typed, so the editor's own mount-focus frame has already run.
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Dompet caret");
  const opening = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await opening.click();
  await page.keyboard.press("Control+A");
  await opening.pressSequentially("1250");
  await expect(opening).toHaveValue("1.250");
  await pauseClock(page);
  await page.keyboard.press("Control+A");
  await page.clock.fastForward(20);
  await expect.poll(() => selectionOf(opening)).toEqual({ start: 0, end: 5 });
  await page.keyboard.type("-99");
  await expect(opening).toHaveValue("-99");
  await page.clock.resume();
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByText("-Rp99", { exact: true })).toBeVisible();

  // Koreksi saldo awal: seeded account opening is 1.000.000.
  await page.getByRole("button", { name: "Koreksi saldo awal Tunai" }).click();
  const correction = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await correction.click();
  await page.keyboard.press("Control+A");
  await correction.pressSequentially("1250");
  await expect(correction).toHaveValue("1.250");
  await pauseClock(page);
  await page.keyboard.press("Control+A");
  await page.clock.fastForward(20);
  await page.keyboard.type("99");
  await expect(correction).toHaveValue("99");
  await page.clock.resume();
  await page.getByRole("button", { name: "Tinjau koreksi" }).click();
  await page.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(
    page.getByRole("status").filter({
      hasText: "Koreksi saldo awal tersimpan.",
    }),
  ).toBeVisible();

  // Edit transaksi: create then edit an expense of Rp99 down/up by Ctrl+A.
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  const amount = await openExpenseForm(page);
  await amount.fill("1250");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Transaksi tersimpan." }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Belanja uji nominal/ }).click();
  await page.getByRole("link", { name: "Ubah transaksi" }).click();
  const editAmount = page.getByLabel("Nominal", { exact: true });
  await expect(editAmount).toHaveValue("1.250");
  await pauseClock(page);
  await page.keyboard.press("Control+A");
  await page.clock.fastForward(20);
  await expect
    .poll(() => selectionOf(editAmount))
    .toEqual({
      start: 0,
      end: 5,
    });
  await editAmount.pressSequentially("99");
  await expect(editAmount).toHaveValue("99");
  await page.clock.resume();
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Konfirmasi perubahan transaksi",
  });
  await confirmation.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByRole("region", { name: "Rincian transaksi" }),
  ).toContainText("-Rp99");
});

test("rapid Ctrl+A replacement keeps the intended amount across 40 cycles", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await installClock(page);
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await pauseClock(page);
  for (let cycle = 0; cycle < 40; cycle++) {
    await amount.pressSequentially("1250");
    await expect(amount).toHaveValue("1.250");
    await page.keyboard.press("Control+A");
    await page.clock.fastForward(20);
    await expect
      .poll(() => selectionOf(amount), { message: `cycle ${cycle}` })
      .toEqual({ start: 0, end: 5 });
    await amount.pressSequentially("99");
    await expect(amount).toHaveValue("99");
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await expect(amount).toHaveValue("");
  }
});

// ---------------------------------------------------------------------------
// Privacy lifecycle: toggling amount hiding unmounts and remounts the
// transaction <form>. The native beforeinput listener must follow the new
// element, otherwise deleting only the selected separator deletes a digit.

async function togglePrivacy(page: Page) {
  await page.getByRole("button", { name: /nominal/ }).click();
}

test("selected-separator deletion survives a privacy toggle in an open expense form", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");

  await togglePrivacy(page);
  await expect(page.getByLabel("Nominal", { exact: true })).toHaveCount(0);
  await togglePrivacy(page);
  await expect(amount).toHaveValue("1.250");

  await selectRange(amount, 1, 2); // 1[.]250
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 1, end: 2 });
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("1.250");
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 1, end: 1 });

  await selectRange(amount, 1, 2);
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 1, end: 2 });
  await page.keyboard.press("Backspace");
  await expect(amount).toHaveValue("1.250");

  // Draft fields survive the toggles and the stored amount is unchanged.
  await expect(page.getByLabel("Judul", { exact: true })).toHaveValue(
    "Belanja uji nominal",
  );
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");
});

test("selected-separator deletion works when the form first opens with privacy on", async ({
  page,
}) => {
  await setupProfile(page);
  await togglePrivacy(page);
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await expect(page.getByLabel("Nominal", { exact: true })).toHaveCount(0);
  await togglePrivacy(page);

  const amount = page.getByLabel("Nominal", { exact: true });
  await expect(amount).toBeVisible();
  await fillJudul(page, "Belanja uji nominal");
  await page
    .getByLabel("Kategori", { exact: true })
    .selectOption({ label: "Belanja" });
  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");
  await selectRange(amount, 1, 2);
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 1, end: 2 });
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("1.250");
  await selectRange(amount, 1, 2);
  await page.keyboard.press("Backspace");
  await expect(amount).toHaveValue("1.250");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");
});

test("selected-separator deletion survives ten privacy toggle cycles", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");
  for (let cycle = 0; cycle < 10; cycle++) {
    await togglePrivacy(page);
    await togglePrivacy(page);
    await expect(amount).toHaveValue("1.250");
    await selectRange(amount, 1, 2);
    await expect
      .poll(() => selectionOf(amount), { message: `toggle cycle ${cycle}` })
      .toEqual({ start: 1, end: 2 });
    await page.keyboard.press(cycle % 2 === 0 ? "Delete" : "Backspace");
    await expect(amount).toHaveValue("1.250");
  }
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");
});

test("privacy toggled from another tab does not break separator selection deletion", async ({
  page,
  context,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("1250");
  await expect(amount).toHaveValue("1.250");

  const other = await context.newPage();
  await other.goto("/");
  await togglePrivacy(other);
  await expect(page.getByLabel("Nominal", { exact: true })).toHaveCount(0);
  await togglePrivacy(other);
  await expect(amount).toHaveValue("1.250");

  await selectRange(amount, 1, 2);
  await expect.poll(() => selectionOf(amount)).toEqual({ start: 1, end: 2 });
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("1.250");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp998.750");
});

test("privacy toggle keeps separator selection intact in income and transfer fee", async ({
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

  // Income nominal.
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("income");
  await fillJudul(page, "Gaji uji privasi");
  await page
    .getByLabel("Kategori", { exact: true })
    .selectOption({ label: "Gaji" });
  const incomeAmount = page.getByLabel("Nominal", { exact: true });
  await incomeAmount.fill("1250");
  await togglePrivacy(page);
  await togglePrivacy(page);
  await expect(incomeAmount).toHaveValue("1.250");
  await selectRange(incomeAmount, 1, 2);
  await page.keyboard.press("Delete");
  await expect(incomeAmount).toHaveValue("1.250");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.001.250");

  // Transfer fee.
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("transfer");
  await page.getByLabel("Nominal", { exact: true }).fill("500000");
  await fillJudul(page, "Transfer uji privasi");
  await page
    .getByLabel("Rekening tujuan")
    .selectOption({ label: "Tujuan sintetis" });
  const fee = page.getByLabel("Biaya transfer (opsional)", { exact: true });
  await fee.fill("1250");
  await togglePrivacy(page);
  await togglePrivacy(page);
  await expect(fee).toHaveValue("1.250");
  await selectRange(fee, 1, 2);
  await page.keyboard.press("Backspace");
  await expect(fee).toHaveValue("1.250");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
});

test("privacy toggle keeps separator selection intact in account forms", async ({
  page,
}) => {
  // Onboarding (no profile yet): open with privacy already on.
  await page.goto("/mulai");
  await togglePrivacy(page);
  await expect(page.getByLabel("Saldo awal (Rp)")).toHaveCount(0);
  await togglePrivacy(page);
  const opening = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await expect(opening).toBeVisible();
  await opening.fill("1250");
  await expect(opening).toHaveValue("1.250");
  await selectRange(opening, 1, 2);
  await page.keyboard.press("Delete");
  await expect(opening).toHaveValue("1.250");
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.250");

  // Tambah rekening + koreksi saldo awal.
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Dompet privasi");
  const added = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await added.fill("1250");
  await togglePrivacy(page);
  await togglePrivacy(page);
  await expect(added).toHaveValue("1.250");
  await selectRange(added, 1, 2);
  await page.keyboard.press("Backspace");
  await expect(added).toHaveValue("1.250");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Koreksi saldo awal Tunai" }).click();
  const correction = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await correction.fill("12500");
  await togglePrivacy(page);
  await togglePrivacy(page);
  await expect(correction).toHaveValue("12.500");
  await selectRange(correction, 2, 3);
  await page.keyboard.press("Delete");
  await expect(correction).toHaveValue("12.500");
  await page.getByRole("button", { name: "Tinjau koreksi" }).click();
  await page.getByRole("button", { name: "Simpan koreksi" }).click();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp13.750");
});

// ---------------------------------------------------------------------------
// Stale selection: a beforeinput that changes nothing (Delete at the end,
// Backspace at the start) must not leave deletion evidence behind for a
// later metadata-free replacement.

test("a no-op Delete at the end does not turn a later fractional replacement into a valid amount", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("12500");
  await expect(amount).toHaveValue("12.500");
  await amount.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("12.500");

  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await discardAndAssertBalance(page, "Rp1.000.000");
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp1.000.000");
  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Belanja uji nominal/ }),
  ).toHaveCount(0);

  // Correcting to a valid amount still saves that exact amount.
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  const retry = page.getByLabel("Nominal", { exact: true });
  await replaceWithoutMetadata(retry, "1250");
  await expect(retry).toHaveValue("1.250");
  await fillJudul(page, "Belanja uji nominal");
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

test("a no-op Backspace at the start does not turn a later fractional replacement into a valid amount", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("12500");
  await expect(amount).toHaveValue("12.500");
  await amount.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect(amount).toHaveValue("12.500");

  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
  await discardAndAssertBalance(page, "Rp1.000.000");
});

test("no-op edits do not affect later replacements across shapes", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  const cases = [
    {
      fill: "1250",
      formatted: "1.250",
      key: "End",
      press: "Delete",
      replacement: "1.25",
      expected: "1.25",
    },
    {
      fill: "100000",
      formatted: "100.000",
      key: "End",
      press: "Delete",
      replacement: "100.00",
      expected: "100.00",
    },
    {
      fill: "1000000",
      formatted: "1.000.000",
      key: "Home",
      press: "Backspace",
      replacement: "1.000.00",
      expected: "1.000.00",
    },
    {
      fill: "12500",
      formatted: "12.500",
      key: "End",
      press: "Delete",
      replacement: "1250",
      expected: "1.250",
    },
    {
      fill: "12500",
      formatted: "12.500",
      key: "Home",
      press: "Backspace",
      replacement: "1.250",
      expected: "1.250",
    },
    {
      fill: "12500",
      formatted: "12.500",
      key: "End",
      press: "Delete",
      replacement: "",
      expected: "",
    },
  ] as const;
  for (const { fill, formatted, key, press, replacement, expected } of cases) {
    await amount.fill(fill);
    await expect(amount).toHaveValue(formatted);
    await amount.click();
    await page.keyboard.press(key);
    await page.keyboard.press(press);
    await expect(amount).toHaveValue(formatted);
    await replaceWithoutMetadata(amount, replacement);
    await expect(amount).toHaveValue(expected);
  }
});

test("a stale capture from the amount field is not used for the transfer fee", async ({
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
  await fillJudul(page, "Transfer uji stale");
  await page
    .getByLabel("Rekening tujuan")
    .selectOption({ label: "Tujuan sintetis" });

  const amount = page.getByLabel("Nominal", { exact: true });
  await amount.fill("12500");
  await expect(amount).toHaveValue("12.500");
  await amount.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("12.500");

  const fee = page.getByLabel("Biaya transfer (opsional)", { exact: true });
  await fee.fill("12500");
  await expect(fee).toHaveValue("12.500");
  await replaceWithoutMetadata(fee, "12.50");
  await expect(fee).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("biaya Rupiah");
  await expect(fee).toHaveValue("12.50");

  // And the reverse direction: stale fee capture must not bless the amount.
  await fee.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect(fee).toHaveValue("12.50");
  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("12.50");
});

test("stale captures do not survive focus change, kind change or privacy toggle", async ({
  page,
}) => {
  await setupProfile(page);
  const amount = await openExpenseForm(page);
  await amount.fill("12500");
  await expect(amount).toHaveValue("12.500");

  // Focus change.
  await amount.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await page.getByLabel("Judul", { exact: true }).click();
  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");

  // Kind change (expense -> income -> expense keeps the amount draft).
  await amount.fill("12500");
  await amount.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await page.getByLabel("Jenis transaksi").selectOption("income");
  await page.getByLabel("Jenis transaksi").selectOption("expense");
  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");

  // Privacy toggle.
  await amount.fill("12500");
  await amount.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await togglePrivacy(page);
  await togglePrivacy(page);
  await expect(amount).toHaveValue("12.500");
  await replaceWithoutMetadata(amount, "12.50");
  await expect(amount).toHaveValue("12.50");
  await page.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await discardAndAssertBalance(page, "Rp1.000.000");
});

test("a no-op Delete does not bless a signed fractional opening balance", async ({
  page,
}) => {
  await setupProfile(page);
  await page.getByRole("link", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();
  await page.getByLabel("Nama rekening").fill("Dompet stale");
  const amount = page.getByLabel("Saldo awal (Rp)", { exact: true });
  await amount.fill("-12500");
  await expect(amount).toHaveValue("-12.500");
  await amount.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await expect(amount).toHaveValue("-12.500");

  await replaceWithoutMetadata(amount, "-12.50");
  await expect(amount).toHaveValue("-12.50");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(page.getByRole("alert")).toContainText("tanpa pecahan");
  await expect(amount).toHaveValue("-12.50");
  await expect(page.getByRole("heading", { name: "Dompet stale" })).toHaveCount(
    0,
  );

  await replaceWithoutMetadata(amount, "-1250");
  await expect(amount).toHaveValue("-1.250");
  await page.getByRole("button", { name: "Simpan rekening" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Rekening ditambahkan." }),
  ).toBeVisible();
  await expect(page.getByText("-Rp1.250", { exact: true })).toBeVisible();
});
