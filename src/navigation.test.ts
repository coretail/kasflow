import { expect, it } from "vitest";
import {
  getNavigationNotice,
  safeReturnTo,
  setPendingNotice,
  syncNavigationNotice,
} from "./navigation";

it("accepts only allowed internal application routes", () => {
  for (const route of [
    "/",
    "/mulai",
    "/pengaturan",
    "/emas",
    "/emas/123",
    "/emas/123/ubah",
    "/riwayat",
    "/riwayat/abc",
    "/riwayat/abc/ubah",
    "/tagihan",
    "/tagihan/abc",
    "/tagihan/abc/bayar",
    "/tagihan/abc/pembayaran/pay-1",
    "/tagihan/abc/pembayaran/pay-1/ubah",
  ]) {
    expect(safeReturnTo(route, "/fallback")).toBe(route);
  }
});

it("rejects external, protocol-relative, query, and unknown routes", () => {
  for (const route of [
    "https://example.com",
    "//example.com",
    "/\\example.com",
    "/emas?aksi=jual",
    "/baru",
    "/tidak-ada",
    "javascript:alert(1)",
    "",
    null,
    undefined,
    42,
  ]) {
    expect(safeReturnTo(route, "/fallback")).toBe("/fallback");
  }
});

it("keeps a return notice for its destination and children, then clears it elsewhere", () => {
  setPendingNotice("/emas", "Transaksi emas tersimpan.");
  expect(getNavigationNotice()).toEqual({
    path: "/emas",
    text: "Transaksi emas tersimpan.",
  });
  syncNavigationNotice("/emas");
  expect(getNavigationNotice()).toBeDefined();
  syncNavigationNotice("/emas/detail");
  expect(getNavigationNotice()).toBeDefined();
  syncNavigationNotice("/riwayat");
  expect(getNavigationNotice()).toBeUndefined();
});
