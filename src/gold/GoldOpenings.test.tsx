import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Profile } from "../accounts/accounts";
import { ProfileContext } from "../accounts/profile-context";
import PreferencesProvider from "../preferences/PreferencesProvider";
import GoldOpenings from "./GoldOpenings";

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

function profile(): Profile {
  return {
    settings: { id: "settings", startDate: "2026-12-01" },
    accounts: [],
    transactions: [],
    categories: [],
    liabilities: [],
    installments: [],
    payments: [],
    goldOpenings: [],
    balances: { byAccount: new Map(), total: 0 },
  } as unknown as Profile;
}

function show(options: { strict?: boolean } = {}) {
  const repo = {
    commitWith: vi.fn(
      async (
        _operationId: string,
        _stores: readonly string[],
        plan: (
          read: { list: (store: string) => Promise<unknown[]> },
          context: { now: string },
        ) => Promise<unknown>,
      ) => {
        await plan(
          {
            list: async (store) =>
              store === "settings"
                ? [{ id: "settings", startDate: "2026-12-01" }]
                : [],
          },
          { now: "2026-12-16T03:00:00.000Z" },
        );
        return "committed";
      },
    ),
    list: vi.fn(async () => []),
  };
  const data = profile();
  const view = (
    <ProfileContext.Provider
      value={{
        repo: repo as never,
        state: { status: "ready", profile: data },
        retry: vi.fn(),
      }}
    >
      <PreferencesProvider>
        <GoldOpenings profile={data} />
      </PreferencesProvider>
    </ProfileContext.Provider>
  );
  const router = createMemoryRouter([
    {
      path: "/",
      element: options.strict ? <StrictMode>{view}</StrictMode> : view,
    },
  ]);
  return render(<RouterProvider router={router} />);
}

it("focuses an invalid gold opening weight after commit without animation frames", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Catat saldo awal" }));
  const weight = screen.getByLabelText("Berat (gram)") as HTMLInputElement;
  fireEvent.click(screen.getByRole("button", { name: "Simpan saldo awal" }));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("empat desimal"),
  );
  expect(weight).toBeEnabled();
  expect(weight).toHaveFocus();
  expect(frames).toHaveLength(0);
  const cost = screen.getByLabelText(
    "Total modal awal (opsional)",
  ) as HTMLInputElement;
  cost.focus();
  act(() => {
    for (const frame of frames.splice(0)) frame(performance.now());
  });
  expect(cost).toHaveFocus();
  expect(weight).not.toHaveFocus();
});

it("focuses the custom brand input under StrictMode when the brand is invalid", async () => {
  show({ strict: true });
  fireEvent.click(screen.getByRole("button", { name: "Catat saldo awal" }));
  fireEvent.change(screen.getByLabelText("Merek", { exact: true }), {
    target: { value: "Lainnya" },
  });
  const custom = screen.getByLabelText("Nama merek") as HTMLInputElement;
  fireEvent.change(custom, { target: { value: "   " } });
  fireEvent.change(screen.getByLabelText("Berat (gram)"), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Simpan saldo awal" }));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("Isi nama merek."),
  );
  expect(custom).toBeEnabled();
  expect(custom).toHaveFocus();
  expect(frames).toHaveLength(0);
});
