import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode, type ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PreferencesProvider from "../preferences/PreferencesProvider";
import { AccountInputError } from "./accounts";
import AccountForm from "./AccountForm";

let frames: FrameRequestCallback[] = [];

beforeEach(() => {
  frames = [];
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function show(
  onSave: ComponentProps<typeof AccountForm>["onSave"],
  options: {
    strict?: boolean;
    preview?: ComponentProps<typeof AccountForm>["preview"];
  } = {},
) {
  const form = (
    <PreferencesProvider>
      <AccountForm
        initial={{
          name: "Dompet uji",
          openingDate: "2026-12-15",
          openingBalance: "12500",
        }}
        today="2026-12-15"
        submitLabel="Simpan rekening"
        preview={options.preview}
        onSave={onSave}
        onDone={vi.fn()}
      />
    </PreferencesProvider>
  );
  return render(options.strict ? <StrictMode>{form}</StrictMode> : form);
}

it("focuses the invalid account field after an async rejection even when animation frames are withheld", async () => {
  const onSave = vi
    .fn()
    .mockRejectedValue(
      new AccountInputError(
        "openingBalance",
        "Isi nominal Rupiah tanpa pecahan dan dalam batas angka yang aman.",
      ),
    );
  show(onSave);
  const amount = screen.getByLabelText("Saldo awal (Rp)") as HTMLInputElement;
  fireEvent.click(screen.getByRole("button", { name: "Simpan rekening" }));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("tanpa pecahan"),
  );
  expect(amount).toBeEnabled();
  expect(amount).toHaveFocus();
  expect(frames).toHaveLength(0);
});

it("restores invalid field focus under StrictMode", async () => {
  const onSave = vi
    .fn()
    .mockRejectedValue(new AccountInputError("name", "Isi nama rekening."));
  show(onSave, { strict: true });
  const name = screen.getByLabelText("Nama rekening") as HTMLInputElement;
  fireEvent.click(screen.getByRole("button", { name: "Simpan rekening" }));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("Isi nama rekening."),
  );
  expect(name).toHaveFocus();
});

it("never schedules a stale frame that can steal focus after validation fails", async () => {
  const onSave = vi
    .fn()
    .mockRejectedValue(new AccountInputError("name", "Isi nama rekening."));
  show(onSave);
  const name = screen.getByLabelText("Nama rekening") as HTMLInputElement;
  const amount = screen.getByLabelText("Saldo awal (Rp)") as HTMLInputElement;
  fireEvent.click(screen.getByRole("button", { name: "Simpan rekening" }));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("Isi nama rekening."),
  );
  expect(name).toHaveFocus();
  amount.focus();
  act(() => {
    for (const frame of frames.splice(0)) frame(performance.now());
  });
  expect(amount).toHaveFocus();
  expect(name).not.toHaveFocus();
});

it("focuses the correction preview heading without relying on animation frames", () => {
  const onSave = vi.fn();
  show(onSave, { preview: () => ({ before: 0, after: 12_500 }) });
  fireEvent.click(screen.getByRole("button", { name: "Simpan rekening" }));
  expect(
    screen.getByRole("heading", { name: "Konfirmasi koreksi saldo awal" }),
  ).toHaveFocus();
  expect(onSave).not.toHaveBeenCalled();
});
