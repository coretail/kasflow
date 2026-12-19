import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const specInstant = new Date("2026-12-15T03:00:00.000Z");
const ac09Instant = new Date("2026-12-31T03:00:00.000Z");

const priceFile = {
  schemaVersion: 1,
  generatedAt: "2026-12-15T02:30:00.000Z",
  prices: [
    {
      brand: "ANTAM",
      source: "Fixture sintetis",
      publishedDate: "2026-12-15",
      sellPerGram: 2_504_000,
      buybackPerGram: 2_204_000,
      fetchedAt: "2026-12-15T02:00:00.000Z",
    },
  ],
};

type Row = Record<string, unknown>;

interface StoreSeed {
  settings: Row[];
  accounts: Row[];
  categories: Row[];
  transactions: Row[];
  liabilities: Row[];
  installments: Row[];
  payments: Row[];
  goldOpenings: Row[];
  goldManualPrices: Row[];
}

function meta(id: string, date: string): Row {
  return {
    id,
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
    revision: 1,
  };
}

function settings(startDate: string): Row {
  return {
    ...meta("00000000-0000-4000-8000-000000000000", startDate),
    scope: "local",
    currency: "IDR",
    timeZone: "Asia/Jakarta",
    schemaVersion: 1,
    startDate,
  };
}

function accountSeed(
  id: string,
  name: string,
  openingDate: string,
  openingBalance: number,
): Row {
  return {
    ...meta(id, openingDate),
    name,
    openingDate,
    openingBalance,
    archivedAt: null,
  };
}

function categorySeed(
  id: string,
  name: string,
  kind: "income" | "expense",
  systemKey: string | null = null,
): Row {
  return {
    ...meta(id, "2026-12-01"),
    name,
    kind,
    systemKey,
    archivedAt: null,
  };
}

function transactionSeed(
  id: string,
  kind: string,
  values: {
    accountId: string;
    amount: number;
    date: string;
    title: string;
    categoryId?: string | null;
    liabilityId?: string | null;
    destinationId?: string | null;
    fee?: number;
    gold?: Row | null;
  },
): Row {
  return {
    ...meta(id, values.date),
    kind,
    accountId: values.accountId,
    destinationId: values.destinationId ?? null,
    categoryId: values.categoryId ?? null,
    liabilityId: values.liabilityId ?? null,
    amount: values.amount,
    fee: values.fee ?? 0,
    date: values.date,
    title: values.title,
    notes: null,
    gold: values.gold ?? null,
  };
}

function specStores(goldOpenings: Row[] = []): StoreSeed {
  const account = "00000000-0000-4000-8000-000000000001";
  const paylater = "00000000-0000-4000-8000-000000000301";
  const repayment = "00000000-0000-4000-8000-000000000203";
  return {
    settings: [settings("2026-12-01")],
    accounts: [accountSeed(account, "BCA", "2026-12-01", 2_000_000)],
    categories: [
      categorySeed("00000000-0000-4000-8000-000000000101", "Gaji", "income"),
      categorySeed(
        "00000000-0000-4000-8000-000000000102",
        "Makanan & minuman",
        "expense",
      ),
      categorySeed(
        "00000000-0000-4000-8000-000000000103",
        "Biaya admin",
        "expense",
        "admin_fee",
      ),
    ],
    transactions: [
      transactionSeed("00000000-0000-4000-8000-000000000201", "income", {
        accountId: account,
        categoryId: "00000000-0000-4000-8000-000000000101",
        amount: 5_000_000,
        date: "2026-12-01",
        title: "Gaji",
      }),
      transactionSeed("00000000-0000-4000-8000-000000000202", "expense", {
        accountId: account,
        categoryId: "00000000-0000-4000-8000-000000000102",
        amount: 500_000,
        date: "2026-12-02",
        title: "Belanja",
      }),
      transactionSeed(repayment, "repayment", {
        accountId: account,
        liabilityId: paylater,
        amount: 400_000,
        date: "2026-12-05",
        title: "Pembayaran tagihan",
      }),
    ],
    liabilities: [
      {
        ...meta(paylater, "2026-12-01"),
        kind: "paylater",
        origin: "new",
        party: "SPayLater",
        title: "Belanja PayLater",
        recordedDate: "2026-12-01",
        totalDue: 1_200_000,
        term: 3,
        firstDueDate: "2026-12-05",
      },
    ],
    installments: [
      {
        ...meta("00000000-0000-4000-8000-000000000302", "2026-12-05"),
        liabilityId: paylater,
        sequence: 1,
        dueDate: "2026-12-05",
        amount: 400_000,
      },
      {
        ...meta("00000000-0000-4000-8000-000000000303", "2027-01-05"),
        liabilityId: paylater,
        sequence: 2,
        dueDate: "2027-01-05",
        amount: 400_000,
      },
      {
        ...meta("00000000-0000-4000-8000-000000000304", "2027-02-05"),
        liabilityId: paylater,
        sequence: 3,
        dueDate: "2027-02-05",
        amount: 400_000,
      },
    ],
    payments: [
      {
        ...meta("00000000-0000-4000-8000-000000000401", "2026-12-05"),
        liabilityId: paylater,
        transactionId: repayment,
      },
    ],
    goldOpenings,
    goldManualPrices: [],
  };
}

function ac09Stores(): StoreSeed {
  const account = "00000000-0000-4000-8000-000000000501";
  const liability = "00000000-0000-4000-8000-000000000502";
  const repayment = "00000000-0000-4000-8000-000000000504";
  return {
    settings: [settings("2026-12-01")],
    accounts: [accountSeed(account, "BCA", "2026-12-01", 1_000_000)],
    categories: [],
    transactions: [
      transactionSeed(repayment, "repayment", {
        accountId: account,
        liabilityId: liability,
        amount: 400_000,
        date: "2026-12-20",
        title: "Pembayaran tagihan",
      }),
    ],
    liabilities: [
      {
        ...meta(liability, "2026-12-01"),
        kind: "paylater",
        origin: "new",
        party: "SPayLater",
        title: "Belanja",
        recordedDate: "2026-12-01",
        totalDue: 400_000,
        term: 1,
        firstDueDate: "2027-01-05",
      },
    ],
    installments: [
      {
        ...meta("00000000-0000-4000-8000-000000000503", "2027-01-05"),
        liabilityId: liability,
        sequence: 1,
        dueDate: "2027-01-05",
        amount: 400_000,
      },
    ],
    payments: [
      {
        ...meta("00000000-0000-4000-8000-000000000505", "2026-12-20"),
        liabilityId: liability,
        transactionId: repayment,
      },
    ],
    goldOpenings: [],
    goldManualPrices: [],
  };
}

async function servePrices(
  page: Page,
  prices: (typeof priceFile)["prices"] = priceFile.prices,
) {
  await page.unroute("**/gold-prices.json");
  await page.route("**/gold-prices.json", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...priceFile, prices }),
    }),
  );
}

async function seed(page: Page, stores: StoreSeed) {
  await page.goto("/mulai");
  await page.getByRole("heading", { name: "Mulai dari saldo awal" }).waitFor();
  await page.evaluate(
    (seedStores) =>
      new Promise<void>((resolve, reject) => {
        const names = Object.keys(seedStores);
        const open = indexedDB.open("kasflow");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(names, "readwrite");
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
          for (const name of names) {
            for (const row of seedStores[name] ?? []) {
              tx.objectStore(name).add(row);
            }
          }
        };
      }),
    stores as unknown as Record<string, Row[]>,
  );
}

async function openSpec(page: Page, goldOpenings: Row[] = []) {
  await page.clock.install({ time: specInstant });
  await servePrices(page);
  await seed(page, specStores(goldOpenings));
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp6.100.000");
}

const specGoldOpening = {
  ...meta("00000000-0000-4000-8000-000000000701", "2026-12-01"),
  brand: "ANTAM",
  weightUnits: 11_000,
  openingCost: 2_000_000,
};

function metricValue(page: Page, scope: string, label: string) {
  return page
    .locator(`${scope} > div`)
    .filter({ has: page.getByText(label, { exact: true }) });
}

test("reconciles the synthetic spec example with the UI and the report table", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSpec(page, [specGoldOpening]);

  const balance = page.getByRole("region", { name: "Saldo aktual" });
  await expect(balance).toContainText("Rp6.100.000");
  await expect(balance).toContainText("Rp800.000");
  await expect(balance).toContainText("Rp5.300.000");
  await expect(balance).toContainText("simulasi");

  const report = page.getByRole("region", { name: "Laporan" });
  await expect(report).toContainText("Desember 2026");
  await expect(
    metricValue(page, ".report-primary", "Uang masuk"),
  ).toContainText("Rp5.000.000");
  await expect(
    metricValue(page, ".report-primary", "Uang keluar"),
  ).toContainText("Rp900.000");
  await expect(
    metricValue(page, ".report-primary", "Arus kas bersih"),
  ).toContainText("+Rp4.100.000");
  await expect(metricValue(page, ".report-detail", "Pendapatan")).toContainText(
    "Rp5.000.000",
  );
  await expect(metricValue(page, ".report-detail", "Belanja")).toContainText(
    "Rp500.000",
  );
  await expect(
    metricValue(page, ".report-detail", "Pembiayaan keluar"),
  ).toContainText("Rp400.000");
  await expect(
    metricValue(page, ".report-detail", "Tagihan periode"),
  ).toContainText("Rp400.000");
  await expect(
    metricValue(page, ".report-detail", "Sisa tagihan periode"),
  ).toContainText("Rp0");
  await expect(report).toContainText("Makanan & minuman");
  await expect(report).toContainText("(100%)");
  await expect(report).toContainText(
    "Belanja termasuk biaya transfer. Pembayaran tagihan ada di pembiayaan.",
  );

  const gold = page.getByRole("region", { name: "Tabungan emas" });
  await expect(gold).toContainText("1,1000 g");
  await expect(gold).toContainText("Rp2.424.400");
  await expect(gold).toContainText("Harga hari ini · 15 Desember 2026");
  await expect(gold).toContainText("Estimasi emas terpisah dari saldo kas.");

  const nextBill = page.getByRole("region", { name: "Tagihan berikutnya" });
  await expect(nextBill).toContainText("SPayLater");
  await expect(nextBill).toContainText("5 Januari 2027");
  await expect(nextBill).toContainText("Rp400.000");

  const recent = page.getByRole("region", { name: "Transaksi terbaru" });
  await expect(recent).toContainText("Pembayaran tagihan");
  await expect(recent).toContainText("-Rp400.000");
  await expect(recent).toContainText("Gaji");
  await expect(recent).toContainText("+Rp5.000.000");

  const tableButton = page.getByRole("button", { name: "Lihat tabel" });
  await tableButton.click();
  const table = page.locator(".report-table");
  await expect(table).toContainText("1 Desember 2026");
  await expect(table).toContainText("31 Desember 2026");
  await expect(table).toContainText("Rp5.000.000");
  await expect(table.locator("tbody tr")).toHaveCount(31);
});

test("AC09: a January bill paid in December keeps December cash, January schedule, and today", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: ac09Instant });
  await servePrices(page, []);
  await seed(page, ac09Stores());
  await page.goto("/");
  const balance = page.getByRole("region", { name: "Saldo aktual" });
  await expect(balance).toContainText("Rp600.000");
  const report = page.getByRole("region", { name: "Laporan" });
  await expect(report).toContainText("Desember 2026");
  await expect(
    metricValue(page, ".report-primary", "Uang keluar"),
  ).toContainText("Rp400.000");
  await expect(
    metricValue(page, ".report-primary", "Arus kas bersih"),
  ).toContainText("-Rp400.000");
  await expect(
    metricValue(page, ".report-detail", "Tagihan periode"),
  ).toContainText("Rp0");

  await page.getByRole("button", { name: "Berikutnya" }).click();
  await expect(report).toContainText("Januari 2027");
  await expect(report).toContainText("Belum ada belanja pada periode ini.");
  await expect(
    metricValue(page, ".report-primary", "Uang keluar"),
  ).toContainText("Rp0");
  await expect(
    metricValue(page, ".report-primary", "Arus kas bersih"),
  ).toContainText("Rp0");
  await expect(
    metricValue(page, ".report-detail", "Tagihan periode"),
  ).toContainText("Rp400.000");
  await expect(
    metricValue(page, ".report-detail", "Sisa tagihan periode"),
  ).toContainText("Rp0");
  await expect(balance).toContainText("Rp600.000");
  await expect(
    page.getByRole("region", { name: "Transaksi terbaru" }),
  ).toContainText("Pembayaran tagihan");

  await page.getByRole("button", { name: "Kini" }).click();
  await expect(report).toContainText("Desember 2026");
  await expect(balance).toContainText("Rp600.000");
});

test("P2: obligations and next bill use the today cutoff", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date("2026-12-04T03:00:00.000Z") });
  await servePrices(page, []);
  await seed(page, specStores());
  await page.goto("/");

  const balance = page.getByRole("region", { name: "Saldo aktual" });
  await expect(balance).toContainText("Rp6.500.000");
  await expect(balance).toContainText("Rp1.200.000");
  await expect(balance).toContainText("Rp5.300.000");

  const nextBill = page.getByRole("region", { name: "Tagihan berikutnya" });
  await expect(nextBill).toContainText("5 Desember 2026");
  await expect(nextBill).toContainText("Segera");
  await expect(nextBill).toContainText("Rp400.000");
  await expect(nextBill).not.toContainText("5 Januari 2027");

  const report = page.getByRole("region", { name: "Laporan" });
  await expect(report).toContainText("Desember 2026");
  await expect(
    metricValue(page, ".report-detail", "Pembiayaan keluar"),
  ).toContainText("Rp0");
  await expect(
    metricValue(page, ".report-detail", "Sisa tagihan periode"),
  ).toContainText("Rp400.000");
});

test("AC14: keyboard, focus tooltip, table, privacy, both themes, and four viewports", async ({
  page,
}) => {
  await page.clock.install({ time: specInstant });
  await servePrices(page);
  await seed(page, specStores([specGoldOpening]));
  await page.goto("/");

  const report = page.getByRole("region", { name: "Laporan" });
  const monthly = page.getByRole("button", { name: "Bulanan" });
  await expect(monthly).toHaveAttribute("aria-pressed", "true");

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await expect(
      page.getByRole("region", { name: "Saldo aktual" }),
    ).toContainText("Rp6.100.000");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }

  const chart = page.getByRole("application");
  await chart.focus();
  await page.keyboard.press("ArrowRight");
  const tooltip = page.locator(".report-chart-tooltip");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Uang masuk");
  await expect(tooltip).toContainText("Uang keluar");
  await expect(tooltip).toContainText("Arus kas bersih");

  const tableButton = page.getByRole("button", { name: "Lihat tabel" });
  await tableButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("table")).toContainText("1 Desember 2026");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("table")).toHaveCount(0);

  await page.getByRole("button", { name: "Tahunan" }).click();
  await expect(report).toContainText("2026");
  await page.getByRole("button", { name: "Mingguan" }).click();
  await expect(report).toContainText("14–20 Des 2026");
  await page.getByRole("button", { name: "Bulanan" }).click();
  await expect(report).toContainText("Desember 2026");

  const next = page.getByRole("button", { name: "Berikutnya" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(report).toContainText("Januari 2027");
  await page.getByRole("button", { name: "Kini" }).click();
  await expect(report).toContainText("Desember 2026");

  const privacy = page.getByRole("button", { name: "Sembunyikan nominal" });
  await privacy.click();
  await expect(
    page.getByText("Grafik dan tabel laporan disembunyikan dalam mode privat."),
  ).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByText("Rp6.100.000")).toHaveCount(0);
  await expect(page.getByText("Rp2.424.400")).toHaveCount(0);
  await expect(page.getByText("Nominal disembunyikan").first()).toBeAttached();
  await expect(page.getByText("Berat disembunyikan").first()).toBeAttached();
  await expect(
    page.getByText("Persentase disembunyikan").first(),
  ).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    1440,
  );
  await privacy.click();

  await page.goto("/pengaturan");
  const theme = page.getByLabel("Tema", { exact: true });
  await theme.selectOption("light");
  await page.goto("/");
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    "rgb(246, 248, 247)",
  );
  await page.goto("/pengaturan");
  await theme.selectOption("dark");
  await page.goto("/");
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    "rgb(13, 23, 21)",
  );
});

test("labels partial gold coverage and switches manual to automatic prices without changing cash", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: specInstant });
  const openings = [
    {
      ...meta("00000000-0000-4000-8000-000000000601", "2026-12-01"),
      brand: "ANTAM",
      weightUnits: 10_000,
      openingCost: 2_000_000,
    },
    {
      ...meta("00000000-0000-4000-8000-000000000602", "2026-12-01"),
      brand: "UBS",
      weightUnits: 10_000,
      openingCost: 2_000_000,
    },
  ];
  await servePrices(page);
  await seed(page, specStores(openings));
  await page.goto("/");

  const gold = page.getByRole("region", { name: "Tabungan emas" });
  await expect(gold).toContainText("Estimasi parsial · 1 dari 2 merek");
  await expect(gold).toContainText("Belum tercakup: UBS.");
  await expect(gold).toContainText("Rp2.204.000");

  await page.goto("/emas");
  await page.getByRole("button", { name: "Isi harga manual" }).click();
  await expect(page.getByLabel("Merek", { exact: true })).toHaveValue("UBS");
  await page.getByLabel("Buyback (Rp/gram)").fill("2100000");
  await page.getByRole("button", { name: "Simpan harga manual" }).click();
  await expect(
    page.getByText("Harga manual tersimpan.", { exact: true }),
  ).toBeVisible();

  await page.goto("/");
  await expect(gold).toContainText("Rp4.304.000");
  await expect(gold).not.toContainText("Estimasi parsial");

  await servePrices(page, [
    ...priceFile.prices,
    {
      brand: "UBS",
      source: "Fixture sintetis",
      publishedDate: "2026-12-15",
      sellPerGram: 2_450_000,
      buybackPerGram: 2_150_000,
      fetchedAt: "2026-12-15T02:30:00.000Z",
    },
  ]);
  await page.goto("/emas");
  await page.getByRole("button", { name: "Perbarui" }).click();
  await page.getByLabel("Merek harga acuan").selectOption("UBS");
  await expect(
    page.getByRole("region", { name: "Harga acuan per gram" }),
  ).toContainText("Rp2.150.000");
  await page.goto("/");
  await expect(gold).toContainText("Rp4.354.000");
  await expect(
    page.getByRole("region", { name: "Saldo aktual" }),
  ).toContainText("Rp6.100.000");
});

test("P3-1: small amounts use adaptive axis labels on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.clock.install({ time: specInstant });
  await servePrices(page, []);
  const stores = specStores();
  const account = "00000000-0000-4000-8000-000000000001";
  stores.transactions = [
    transactionSeed("00000000-0000-4000-8000-000000000801", "income", {
      accountId: account,
      categoryId: "00000000-0000-4000-8000-000000000101",
      amount: 40_000,
      date: "2026-12-01",
      title: "Pendapatan kecil",
    }),
    transactionSeed("00000000-0000-4000-8000-000000000802", "expense", {
      accountId: account,
      categoryId: "00000000-0000-4000-8000-000000000102",
      amount: 10_000,
      date: "2026-12-02",
      title: "Belanja kecil",
    }),
  ];
  stores.liabilities = [];
  stores.installments = [];
  stores.payments = [];
  await seed(page, stores);
  await page.goto("/");

  const axis = page.getByRole("application", {
    name: /Grafik uang masuk dan keluar Desember 2026/,
  });
  await expect(axis).toContainText("Rp0");
  await expect(axis).toContainText("Rp10 rb");
  await expect(axis).toContainText("Rp40 rb");
  const texts = await page
    .locator(".report-chart svg text")
    .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""));
  const valueTicks = texts.filter((text) => text.startsWith("Rp"));
  expect(valueTicks.length).toBeGreaterThan(1);
  expect(valueTicks).toContain("Rp0");
  expect(valueTicks).toContain("Rp10 rb");
  expect(valueTicks).toContain("Rp40 rb");
  expect(valueTicks.join(" ")).not.toContain("jt");
  expect(new Set(valueTicks).size).toBe(valueTicks.length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("P3-2: yearly tooltip, table, and accessible chart label use month and year", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSpec(page, [specGoldOpening]);
  await page.getByRole("button", { name: "Tahunan" }).click();
  const report = page.getByRole("region", { name: "Laporan" });
  await expect(report).toContainText("2026");

  const chart = page.getByRole("application", {
    name: /Grafik uang masuk dan keluar 2026/,
  });
  await expect(chart).toHaveCount(1);

  await page.getByRole("button", { name: "Lihat tabel" }).click();
  const table = page.getByRole("table");
  await expect(
    table.getByRole("columnheader", { name: "Bulan" }),
  ).toBeVisible();
  await expect(table).toContainText("Januari 2026");
  await expect(table).toContainText("Desember 2026");
  await expect(table.locator("tbody")).not.toContainText("1 Desember 2026");
  await expect(table.locator("tbody tr")).toHaveCount(12);
  await expect(table.locator("tbody tr").first()).toContainText("Januari 2026");
  await expect(table.locator("tbody tr").last()).toContainText("Desember 2026");

  await chart.focus();
  const tooltip = page.locator(".report-chart-tooltip");
  await expect(tooltip).toContainText("Januari 2026");
  for (let index = 0; index < 11; index += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(tooltip).toContainText("Desember 2026");
  await expect(tooltip).not.toContainText("1 Desember 2026");
  await expect(tooltip).not.toContainText("31 Desember 2026");
});

test("P3-3: returning to the current period restores automatic Jakarta rollover", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date("2026-12-31T16:58:00.000Z") });
  await servePrices(page, []);
  await seed(page, specStores());
  await page.goto("/");
  const report = page.getByRole("region", { name: "Laporan" });
  await expect(report).toContainText("Desember 2026");

  await page.getByRole("button", { name: "Sebelumnya" }).click();
  await expect(report).toContainText("November 2026");
  await page.getByRole("button", { name: "Berikutnya" }).click();
  await expect(report).toContainText("Desember 2026");

  await page.clock.setSystemTime(new Date("2026-12-31T17:01:00.000Z"));
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(report).toContainText("Januari 2027");

  await page.getByRole("button", { name: "Sebelumnya" }).click();
  await expect(report).toContainText("Desember 2026");
  await page.clock.setSystemTime(new Date("2027-01-31T17:01:00.000Z"));
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(report).toContainText("Desember 2026");
  await page.getByRole("button", { name: "Kini" }).click();
  await expect(report).toContainText("Februari 2027");
});

test("AC14 small screens: keyboard, focus, touch tooltip, table, periods, and privacy", async ({
  browser,
}) => {
  for (const width of [320, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await openSpec(page, [specGoldOpening]);
    const report = page.getByRole("region", { name: "Laporan" });
    const checkWidth = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    await checkWidth();

    const chart = page.getByRole("application");
    await chart.focus();
    await expect(chart).toBeFocused();
    const tooltip = page.locator(".report-chart-tooltip");
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText("1 Desember 2026");
    await page.keyboard.press("ArrowRight");
    await expect(tooltip).toContainText("Uang masuk");
    await expect(tooltip).toContainText("2 Desember 2026");
    await checkWidth();

    const box = await page
      .locator(".report-chart .recharts-wrapper")
      .boundingBox();
    if (!box) throw new Error("Chart wrapper missing");
    const cdp = await context.newCDPSession(page);
    const touchX = box.x + box.width * 0.6;
    const touchY = box.y + box.height * 0.5;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: touchX, y: touchY }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: touchX + 1, y: touchY }],
    });
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText("Uang masuk");
    await expect(tooltip).toContainText("Arus kas bersih");
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });

    const tableButton = page.getByRole("button", { name: "Lihat tabel" });
    await tableButton.focus();
    await expect(tableButton).toBeFocused();
    await page.keyboard.press("Enter");
    const table = page.getByRole("table");
    await expect(table).toBeVisible();
    await expect(table).toContainText("1 Desember 2026");
    await expect(table).toContainText("31 Desember 2026");
    await checkWidth();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("table")).toHaveCount(0);

    const next = page.getByRole("button", { name: "Berikutnya" });
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(report).toContainText("Januari 2027");
    await expect(
      page.getByRole("button", { name: "Sebelumnya" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Sebelumnya" }).click();
    await expect(report).toContainText("Desember 2026");
    await page.getByRole("button", { name: "Tahunan" }).click();
    await expect(report).toContainText("2026");
    await page.getByRole("button", { name: "Bulanan" }).click();
    await expect(report).toContainText("Desember 2026");
    await checkWidth();

    await chart.focus();
    await page.keyboard.press("ArrowRight");
    await expect(tooltip).toBeVisible();
    await page.getByRole("button", { name: "Lihat tabel" }).click();
    await expect(page.getByRole("table")).toBeVisible();

    const privacy = page.getByRole("button", { name: "Sembunyikan nominal" });
    await privacy.click();
    await expect(
      page.getByText(
        "Grafik dan tabel laporan disembunyikan dalam mode privat.",
      ),
    ).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("application")).toHaveCount(0);
    await expect(page.locator(".report-chart-tooltip")).toHaveCount(0);
    const leaked = await page.evaluate(() => {
      const text = document.body.textContent ?? "";
      const attributes = [...document.querySelectorAll("[aria-label],[title]")]
        .map(
          (element) =>
            `${element.getAttribute("aria-label") ?? ""} ${element.getAttribute("title") ?? ""}`,
        )
        .join(" ");
      return `${text} ${attributes}`;
    });
    for (const value of [
      "Rp6.100.000",
      "Rp2.424.400",
      "Rp800.000",
      "Rp5.300.000",
      "1,1000 g",
      "100%",
      "-Rp500.000",
      "+Rp5.000.000",
    ]) {
      expect(leaked).not.toContain(value);
    }
    await expect(
      page.getByText("Nominal disembunyikan").first(),
    ).toBeAttached();
    await expect(page.getByText("Berat disembunyikan").first()).toBeAttached();
    await expect(
      page.getByText("Persentase disembunyikan").first(),
    ).toBeAttached();
    await checkWidth();
    await privacy.click();
    await expect(page.getByRole("application")).toBeVisible();
    await context.close();
  }
});

test("captures dashboard review screenshots", async ({ browser }) => {
  test.skip(
    process.env.KASFLOW_CAPTURE_DASHBOARD_REVIEW !== "1",
    "Dashboard screenshots are captured explicitly",
  );
  const screenshotDir = "docs/review/dashboard";
  await mkdir(screenshotDir, { recursive: true });

  for (const [name, viewport] of [
    ["dashboard-desktop.png", { width: 1440, height: 900 }],
    ["dashboard-phone.png", { width: 390, height: 844 }],
  ] as const) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await openSpec(page, [specGoldOpening]);
    await expect(page.locator(".report-chart svg").first()).toBeVisible();
    await page.screenshot({
      path: `${screenshotDir}/${name}`,
      fullPage: true,
    });
    await context.close();
  }
});
