import { expect, test, type Page } from "@playwright/test";

function jakartaToday(): string {
  return new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Jakarta",
  });
}

function addMonthsClamped(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const targetMonth = (month ?? 1) - 1 + months;
  const targetYear = (year ?? 2026) + Math.floor(targetMonth / 12);
  const monthIndex = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, monthIndex + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(day ?? 1, lastDay);
  return `${targetYear}-${String(monthIndex + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

async function setupProfile(page: Page, openingBalance = "0") {
  await page.goto("/mulai");
  await page
    .getByLabel("Saldo awal (Rp)", { exact: true })
    .fill(openingBalance);
  await page.getByRole("button", { name: "Mulai mencatat" }).click();
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toBeVisible();
}

async function openLiabilityForm(page: Page, jenis: "utang" | "paylater") {
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page
    .getByLabel("Jenis transaksi")
    .selectOption(jenis === "utang" ? "debt" : "paylater");
  await expect(page.getByLabel("Jenis kewajiban")).toHaveValue(
    jenis === "utang" ? "debt" : "paylater",
  );
}

test("AC04 through the UI: new debt inflow, existing debt obligation only", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupProfile(page);
  const today = jakartaToday();
  const nextMonth = addMonthsClamped(today, 1);

  await openLiabilityForm(page, "utang");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Bank Contoh");
  await page.getByLabel("Judul", { exact: true }).fill("Pinjaman modal");
  await page.getByLabel("Total tagihan").fill("1000000");
  await page.getByLabel("Dana diterima").fill("900000");
  await page.getByLabel("Rekening tujuan").selectOption({ index: 1 });
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("3");
  await page.getByLabel("Jatuh tempo pertama").fill(nextMonth);

  const preview = page.getByText("Pratinjau", { exact: true });
  await expect(preview).toBeVisible();
  await expect(page.getByText("Rp333.333").first()).toBeVisible();
  await expect(page.getByText("Rp333.334")).toBeVisible();
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Tagihan tersimpan." }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Pinjaman modal/ }),
  ).toBeVisible();

  await openLiabilityForm(page, "utang");
  await page.getByLabel("Status kewajiban").selectOption("existing");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Koperasi");
  await page.getByLabel("Judul", { exact: true }).fill("Utang lama");
  await page.getByLabel("Total tagihan").fill("200000");
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("2");
  await page.getByLabel("Jatuh tempo pertama").fill("2020-01-05");
  await expect(page.getByText("Tanpa arus kas")).toBeVisible();
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Tagihan tersimpan." }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  const balance = page.getByRole("region", { name: "Saldo aktual" });
  await expect(balance).toContainText("Rp900.000");
  await expect(balance).toContainText("Kewajiban aktif");
  await expect(balance).toContainText("Rp1.200.000");

  await page.getByRole("link", { name: "Riwayat", exact: true }).click();
  await page.getByPlaceholder("Cari judul, catatan, atau pihak").fill("modal");
  await expect(
    page.getByRole("link", { name: /Pinjaman modal/ }),
  ).toContainText("+Rp900.000");
  await page
    .getByPlaceholder("Cari judul, catatan, atau pihak")
    .fill("koperasi");
  await expect(page.getByRole("link", { name: /Utang lama/ })).toContainText(
    "Tanpa arus kas",
  );
});

test("PayLater keeps cash unchanged and deleting a new debt reverses the disbursement", async ({
  page,
}) => {
  await setupProfile(page, "500000");
  const today = jakartaToday();
  const nextMonth = addMonthsClamped(today, 1);
  const balanceRegion = page.getByRole("region", { name: "Saldo aktual" });

  await openLiabilityForm(page, "paylater");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("SPayLater");
  await page.getByLabel("Judul", { exact: true }).fill("Belanja ponsel");
  await page.getByLabel("Total tagihan").fill("1200000");
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("3");
  await page.getByLabel("Jatuh tempo pertama").fill(nextMonth);
  await expect(page.getByText("Tanpa arus kas")).toBeVisible();
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("link", { name: /Belanja ponsel/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(balanceRegion).toContainText("Rp500.000");
  await expect(balanceRegion).toContainText("Rp1.200.000");

  await openLiabilityForm(page, "utang");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Bank Contoh");
  await page.getByLabel("Judul", { exact: true }).fill("Pinjaman kecil");
  await page.getByLabel("Total tagihan").fill("100000");
  await page.getByLabel("Dana diterima").fill("80000");
  await page.getByLabel("Rekening tujuan").selectOption({ index: 1 });
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Jatuh tempo pertama").fill(nextMonth);
  const save = page.getByRole("button", { name: "Simpan tagihan" });
  await save.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(page.getByRole("link", { name: /Pinjaman kecil/ })).toHaveCount(
    1,
  );
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(balanceRegion).toContainText("Rp580.000");

  await page.getByRole("link", { name: "Tagihan", exact: true }).click();
  await page.getByRole("link", { name: /Pinjaman kecil/ }).click();
  await page.getByRole("button", { name: "Hapus tagihan" }).click();
  const removal = page.getByRole("dialog", { name: "Hapus Pinjaman kecil?" });
  await expect(removal).toContainText("Rp500.000");
  await removal.getByRole("button", { name: "Hapus tagihan" }).click();
  await expect(page.getByRole("status")).toContainText("Tagihan dihapus.");
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await expect(balanceRegion).toContainText("Rp500.000");
  await expect(balanceRegion).toContainText("Rp1.200.000");
});

test("shows field errors, keeps input, hides amounts in privacy mode, and edits a contract", async ({
  page,
}) => {
  await setupProfile(page, "0");
  const today = jakartaToday();
  const tomorrow = new Date(
    Date.UTC(
      Number(today.slice(0, 4)),
      Number(today.slice(5, 7)) - 1,
      Number(today.slice(8, 10)) + 1,
    ),
  )
    .toISOString()
    .slice(0, 10);
  const nextMonth = addMonthsClamped(today, 1);

  await openLiabilityForm(page, "utang");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Bank Contoh");
  await page.getByLabel("Judul", { exact: true }).fill("Utang uji validasi");
  await page.getByLabel("Total tagihan").fill("100000");
  await page.getByLabel("Dana diterima").fill("150000");
  await page.getByLabel("Rekening tujuan").selectOption({ index: 1 });
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Jatuh tempo pertama").fill(nextMonth);
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "tidak boleh melebihi total tagihan",
  );
  await expect(page.getByLabel("Dana diterima")).toBeFocused();
  await expect(page.getByLabel("Judul", { exact: true })).toHaveValue(
    "Utang uji validasi",
  );

  await page.getByLabel("Dana diterima").fill("100000");
  await page.getByLabel("Tanggal pencatatan").fill(tomorrow);
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "tidak boleh setelah hari ini",
  );
  await expect(page.getByLabel("Tanggal pencatatan")).toBeFocused();

  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("link", { name: /Utang uji validasi/ }),
  ).toBeVisible();

  await page.getByRole("link", { name: /Utang uji validasi/ }).click();
  await page.getByRole("link", { name: "Ubah tagihan" }).click();
  await page.getByLabel("Total tagihan").fill("200000");
  await page.getByLabel("Dana diterima").fill("180000");
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Konfirmasi perubahan tagihan",
  });
  await expect(confirmation).toContainText("Rp100.000");
  await expect(confirmation).toContainText("Rp180.000");
  await confirmation.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByRole("region", { name: "Rincian tagihan" }),
  ).toContainText("Rp200.000");

  await page.getByRole("button", { name: "Sembunyikan nominal" }).click();
  await expect(page.getByText("Rp200.000", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ubah tagihan" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hapus tagihan" })).toHaveCount(
    0,
  );
});

test("rejects a stale two-tab edit instead of restoring Rp250.000 over Rp500.000", async ({
  page,
  context,
}) => {
  await setupProfile(page, "0");
  const today = jakartaToday();
  const nextMonth = addMonthsClamped(today, 1);

  await openLiabilityForm(page, "utang");
  await page.getByLabel("Pihak / pemberi pinjaman").fill("Bank Contoh");
  await page.getByLabel("Judul", { exact: true }).fill("Tagihan dua tab");
  await page.getByLabel("Total tagihan").fill("250000");
  await page.getByLabel("Dana diterima").fill("250000");
  await page.getByLabel("Rekening tujuan").selectOption({ index: 1 });
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("1");
  await page.getByLabel("Jatuh tempo pertama").fill(nextMonth);
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("link", { name: /Tagihan dua tab/ }),
  ).toBeVisible();

  // First tab opens the edit form at Rp250.000 and stays there.
  await page.getByRole("link", { name: /Tagihan dua tab/ }).click();
  await page.getByRole("link", { name: "Ubah tagihan" }).click();
  await expect(page.getByLabel("Total tagihan")).toHaveValue("250.000");
  const editUrl = page.url();

  // Second tab raises the bill to Rp500.000 and saves.
  const other = await context.newPage();
  await other.goto(editUrl);
  await expect(other.getByLabel("Total tagihan")).toHaveValue("250.000");
  await other.getByLabel("Total tagihan").fill("500000");
  await other.getByLabel("Dana diterima").fill("500000");
  await other.getByRole("button", { name: "Tinjau perubahan" }).click();
  const otherConfirmation = other.getByRole("dialog", {
    name: "Konfirmasi perubahan tagihan",
  });
  await otherConfirmation
    .getByRole("button", { name: "Simpan perubahan" })
    .click();
  const otherDetail = other.getByRole("region", { name: "Rincian tagihan" });
  await expect(otherDetail).toContainText("Rp500.000");

  // First tab's live preview now shows the Rp500.000 disbursement, so it
  // has seen the second tab's revision before it tries to save.
  await expect(
    page.getByText("Rp500.000", { exact: true }).first(),
  ).toBeVisible();

  // First tab changes only the title on its stale draft and confirms.
  await page.getByLabel("Judul", { exact: true }).fill("Judul tab pertama");
  await page.getByRole("button", { name: "Tinjau perubahan" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Konfirmasi perubahan tagihan",
  });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Simpan perubahan" }).click();

  await expect(page.getByRole("alert")).toContainText(
    "Data sudah berubah. Muat ulang sebelum menyimpan kembali.",
  );
  await expect(
    page.getByRole("button", { name: "Muat ulang tagihan" }),
  ).toBeVisible();
  await expect(page.getByLabel("Judul", { exact: true })).toHaveValue(
    "Judul tab pertama",
  );
  await expect(page.getByLabel("Total tagihan")).toHaveValue("250.000");

  await expect(otherDetail).toContainText("Rp500.000");
  await expect(otherDetail).toContainText("Tagihan dua tab");
  await other.close();
});

// Hold requestAnimationFrame callbacks so the deferred autofocus frame
// only runs after fast typing has put focus into the form.
test("deferred autofocus does not steal focus from fast-typed party and title after selecting PayLater", async ({
  page,
}) => {
  await setupProfile(page);
  await page.evaluate(() => {
    const win = window as unknown as {
      heldRafCallbacks: FrameRequestCallback[];
      originalRaf: typeof window.requestAnimationFrame;
    };
    win.heldRafCallbacks = [];
    win.originalRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      win.heldRafCallbacks.push(callback);
      return win.heldRafCallbacks.length;
    };
  });
  await page.getByRole("link", { name: "Tambah catatan" }).click();
  await page.getByLabel("Jenis transaksi").selectOption("paylater");
  await expect(page.getByLabel("Jenis kewajiban")).toHaveValue("paylater");

  const party = page.getByLabel("Pihak / pemberi pinjaman");
  const title = page.getByLabel("Judul", { exact: true });
  await party.pressSequentially("SPayLater");
  await title.pressSequentially("Belanja ponsel");
  await expect(party).toHaveValue("SPayLater");
  await expect(title).toHaveValue("Belanja ponsel");

  // Release the held frames: the autofocus frame must not steal focus.
  await page.evaluate(() => {
    const win = window as unknown as {
      heldRafCallbacks: FrameRequestCallback[];
      originalRaf: typeof window.requestAnimationFrame;
    };
    window.requestAnimationFrame = win.originalRaf;
    for (const callback of win.heldRafCallbacks.splice(0)) {
      callback(performance.now());
    }
  });
  await expect(title).toBeFocused();
  await expect(party).toHaveValue("SPayLater");
  await expect(title).toHaveValue("Belanja ponsel");

  const today = jakartaToday();
  await page.getByLabel("Total tagihan").fill("1200000");
  await page.getByLabel("Tanggal pencatatan").fill(today);
  await page.getByLabel("Tenor (bulan)").fill("3");
  await page.getByLabel("Jatuh tempo pertama").fill(addMonthsClamped(today, 1));
  await page.getByRole("button", { name: "Simpan tagihan" }).click();
  await expect(
    page.getByRole("link", { name: /Belanja ponsel/ }),
  ).toBeVisible();
});
