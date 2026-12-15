import { expect, test } from "@playwright/test";
import { build } from "vite";
import type { createDatabase } from "../src/data/database";
import type { Change, createLocalRepository } from "../src/data/repository";

declare global {
  interface Window {
    KasFlowDbTest: {
      createDatabase: typeof createDatabase;
      createLocalRepository: typeof createLocalRepository;
    };
  }
}

const createAccount = {
  kind: "create",
  store: "accounts",
  value: {
    id: "a0000000-0000-4000-8000-000000000001",
    name: "Dompet uji dua tab",
    openingBalance: 5000,
    openingDate: "2026-12-01",
    archivedAt: null,
  },
} satisfies Change;

test("IndexedDB keeps the winning edit and rejects the stale form in a second tab", async ({
  page,
  context,
}) => {
  // Bundle the public repository API into the test only; no fixture route ships with the app.
  const bundled = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      lib: {
        entry: "e2e/helpers/database-browser.ts",
        name: "KasFlowDbTest",
        formats: ["iife"],
      },
    },
  });
  const result = Array.isArray(bundled) ? bundled[0] : bundled;
  const chunk =
    result &&
    "output" in result &&
    result.output.find((item) => item.type === "chunk");
  if (!chunk) throw new Error("The IndexedDB test bundle is missing");

  const secondTab = await context.newPage();
  for (const tab of [page, secondTab]) {
    await tab.goto("/");
    await tab.addScriptTag({ content: chunk.code });
  }

  const id = createAccount.value.id;
  await page.evaluate(async (change) => {
    const { createDatabase, createLocalRepository } = window.KasFlowDbTest;
    const repo = createLocalRepository(
      createDatabase("kasflow-tests-two-tabs"),
    );
    await repo.commit("b0000000-0000-4000-8000-000000000001", [change]);
  }, createAccount);

  // Both forms load the same revision before either form saves.
  const readRevision = async (accountId: string) => {
    const { createDatabase, createLocalRepository } = window.KasFlowDbTest;
    const repo = createLocalRepository(
      createDatabase("kasflow-tests-two-tabs"),
    );
    return (await repo.get("accounts", accountId))?.revision;
  };
  const firstRevision = await page.evaluate(readRevision, id);
  const staleRevision = await secondTab.evaluate(readRevision, id);
  expect(firstRevision).toBe(1);
  expect(staleRevision).toBe(1);

  const saveForm = async ({
    change,
    operationId,
  }: {
    change: Change;
    operationId: string;
  }) => {
    const { createDatabase, createLocalRepository } = window.KasFlowDbTest;
    const repo = createLocalRepository(
      createDatabase("kasflow-tests-two-tabs"),
    );
    try {
      return await repo.commit(operationId, [change]);
    } catch (error) {
      return error instanceof Error && "code" in error
        ? error.code
        : "unexpected";
    }
  };
  const changes = [
    {
      change: {
        kind: "update",
        store: "accounts",
        value: { ...createAccount.value, name: "Tab pertama" },
        expectedRevision: firstRevision!,
      },
      operationId: "b0000000-0000-4000-8000-000000000002",
    },
    {
      change: {
        kind: "update",
        store: "accounts",
        value: { ...createAccount.value, name: "Tab kedua" },
        expectedRevision: staleRevision!,
      },
      operationId: "b0000000-0000-4000-8000-000000000003",
    },
  ] satisfies { change: Change; operationId: string }[];
  const [first, second] = changes;
  if (!first || !second) throw new Error("Both test forms are required");
  const results = await Promise.all([
    page.evaluate(saveForm, first),
    secondTab.evaluate(saveForm, second),
  ]);
  expect([...results].sort()).toEqual(["committed", "stale"]);

  await secondTab.reload();
  await secondTab.addScriptTag({ content: chunk.code });
  expect(
    await secondTab.evaluate(async (accountId) => {
      const { createDatabase, createLocalRepository } = window.KasFlowDbTest;
      const repo = createLocalRepository(
        createDatabase("kasflow-tests-two-tabs"),
      );
      return repo.get("accounts", accountId);
    }, id),
  ).toMatchObject({
    revision: 2,
    name: results[0] === "committed" ? "Tab pertama" : "Tab kedua",
  });
});

test("recovers from a transient IndexedDB open error on retry", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const nativeOpen = IDBFactory.prototype.open;
    let failOnce = true;
    IDBFactory.prototype.open = function (name, version) {
      if (name === "kasflow" && failOnce) {
        failOnce = false;
        throw new DOMException(
          "Penyimpanan uji tidak tersedia",
          "SecurityError",
        );
      }
      return nativeOpen.call(this, name, version);
    };
  });
  await page.goto("/");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Penyimpanan lokal belum dapat dibuka");
  await expect(alert).toContainText("KasFlow tidak mereset data Anda");
  await page.getByRole("button", { name: "Coba lagi" }).click();
  await expect(alert).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const databases = await indexedDB.databases();
        return databases.some((database) => database.name === "kasflow");
      }),
    )
    .toBe(true);
});
