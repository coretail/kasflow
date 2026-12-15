import type { Page } from "@playwright/test";

export async function seedHistory(page: Page, count = 0) {
  await page.goto("/mulai");
  // The empty form only appears after the app opens its real IndexedDB schema.
  await page.getByRole("heading", { name: "Mulai dari saldo awal" }).waitFor();
  await page.evaluate(
    (extraRows) =>
      new Promise<void>((resolve, reject) => {
        const id = (number: number) =>
          `a0000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
        const meta = {
          createdAt: "2026-11-01T10:00:00Z",
          updatedAt: "2026-11-01T10:00:00Z",
          revision: 1,
        };
        const common = {
          ...meta,
          fee: 0,
          liabilityId: null,
          destinationId: null,
          categoryId: null,
          gold: null,
          notes: null,
        };
        const open = indexedDB.open("kasflow");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(
            [
              "settings",
              "accounts",
              "categories",
              "transactions",
              "liabilities",
            ],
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
          tx.objectStore("settings").add({
            ...meta,
            id: id(1),
            scope: "local",
            currency: "IDR",
            timeZone: "Asia/Jakarta",
            schemaVersion: 1,
            startDate: "2026-10-01",
          });
          tx.objectStore("accounts").add({
            ...meta,
            id: id(2),
            name: "Asal uji",
            openingDate: "2026-10-01",
            openingBalance: 500000,
            archivedAt: null,
          });
          tx.objectStore("accounts").add({
            ...meta,
            id: id(3),
            name: "Tujuan uji",
            openingDate: "2026-10-01",
            openingBalance: 0,
            archivedAt: null,
          });
          tx.objectStore("categories").add({
            ...meta,
            id: id(4),
            name: "Kopi arsip",
            kind: "expense",
            archivedAt: "2026-11-10T07:00:00Z",
            systemKey: null,
          });
          tx.objectStore("categories").add({
            ...meta,
            id: id(5),
            name: "Gaji uji",
            kind: "income",
            archivedAt: null,
            systemKey: null,
          });
          tx.objectStore("liabilities").add({
            ...meta,
            id: id(7),
            title: "Belanja kredit uji",
            party: "Pihak Lazuardi",
            kind: "paylater",
            origin: "new",
            recordedDate: "2026-11-05",
            firstDueDate: "2026-12-05",
            totalDue: 75000,
            term: 1,
          });
          const store = tx.objectStore("transactions");
          store.add({
            ...common,
            id: id(11),
            kind: "expense",
            title: "Kopi rapat",
            notes: "Proyek Cendana",
            accountId: id(2),
            categoryId: id(4),
            date: "2026-11-03",
            amount: 12000,
          });
          store.add({
            ...common,
            id: id(12),
            kind: "income",
            title: "Honor rapat",
            notes: "Proyek Cendana",
            accountId: id(3),
            categoryId: id(5),
            date: "2026-11-03",
            amount: 100000,
          });
          store.add({
            ...common,
            id: id(13),
            kind: "transfer",
            title: "Pindah dana uji",
            accountId: id(2),
            destinationId: id(3),
            date: "2026-11-04",
            amount: 33000,
            fee: 2500,
          });
          for (let index = 0; index < extraRows; index++) {
            store.add({
              ...common,
              id: id(100 + index),
              title: `Baris gulir ${String(index).padStart(2, "0")}`,
              kind: "expense",
              notes: "Grup gulir",
              accountId: id(2),
              categoryId: id(4),
              amount: 1000,
              date: "2026-11-06",
            });
          }
        };
      }),
    count,
  );
  // Load a new profile snapshot. The seed writes directly to IndexedDB, outside Dexie's observers.
  await page.goto("/riwayat");
  await page.getByRole("link", { name: /Kopi rapat/ }).waitFor();
}
