import { expect, test } from "@playwright/test";

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`keeps navigation and long amounts within ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Beranda", level: 1 }),
    ).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Navigasi utama" });
    await expect(nav.getByRole("link")).toHaveCount(width < 1024 ? 5 : 6);
    for (const link of await nav.getByRole("link").all()) {
      const rect = await link.boundingBox();
      expect(rect?.height).toBeGreaterThanOrEqual(44);
      expect(rect?.width).toBeGreaterThanOrEqual(44);
    }

    // The shell has no stored balances yet. Stress the real nominal box with synthetic text.
    const amount = page.locator(".nominal");
    await amount.evaluate((element) => {
      element.textContent = "Rp9.007.199.254.740.991";
    });
    await expect(amount).toHaveText("Rp9.007.199.254.740.991");
    expect(
      await amount.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}

test("supports keyboard navigation, skip link and route focus on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const skip = page.getByRole("link", { name: "Lewati ke konten" });
  await expect(skip).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  const main = page.getByRole("main");
  await expect(main).toBeFocused();

  await skip.focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Sembunyikan nominal" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Beranda", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  const history = page.getByRole("link", { name: "Riwayat", exact: true });
  await expect(history).toBeFocused();
  expect(
    await history.evaluate((link) => getComputedStyle(link).outlineStyle),
  ).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/riwayat$/);
  await expect(main).toBeFocused();
  await expect(main).toHaveAccessibleName("Riwayat");
  await expect(history).toHaveAttribute("aria-current", "page");
});

test("keeps theme and amount privacy across routes and reloads", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/pengaturan");
  const root = page.locator("html");
  await expect(root).toHaveCSS("background-color", "rgb(13, 23, 21)");
  const theme = page.getByLabel("Tema", { exact: true });
  await theme.selectOption("light");
  await expect(root).toHaveCSS("background-color", "rgb(246, 248, 247)");
  await theme.selectOption("dark");
  await page.emulateMedia({ colorScheme: "light" });
  const privacy = page.getByRole("button", { name: "Sembunyikan nominal" });
  await privacy.focus();
  await page.keyboard.press("Space");
  await page.getByRole("link", { name: "Beranda", exact: true }).click();
  await page.reload();
  await expect(root).toHaveCSS("background-color", "rgb(13, 23, 21)");
  await expect(privacy).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Nominal disembunyikan")).toBeAttached();
  await expect(page.getByText("Belum tersedia")).toHaveCount(0);
  await privacy.click();
  await expect(page.getByText("Belum tersedia")).toBeVisible();
});

test("syncs privacy and theme across tabs without overwriting the other preference", async ({
  page,
  context,
}) => {
  // Existing profiles saved both preferences under one key.
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem(
      "kasflow:appearance",
      JSON.stringify({ theme: "light", hideAmounts: false }),
    );
  });
  await page.reload();

  const settings = await context.newPage();
  await settings.goto("/pengaturan");
  const theme = settings.getByLabel("Tema", { exact: true });
  const privacyButton = (tab: typeof page) =>
    tab.getByRole("button", { name: "Sembunyikan nominal" });

  await expect(theme).toHaveValue("light");
  await expect(privacyButton(settings)).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await privacyButton(page).click();
  await theme.selectOption("dark");

  await expect(privacyButton(settings)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(privacyButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Nominal disembunyikan")).toBeAttached();

  await privacyButton(settings).click();
  await expect(privacyButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
