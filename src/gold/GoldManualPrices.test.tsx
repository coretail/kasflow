import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { useCallback, useMemo, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Profile } from "../accounts/accounts";
import { readProfile, startProfile } from "../accounts/accounts";
import { ProfileContext } from "../accounts/profile-context";
import { createDatabase } from "../data/database";
import {
  createLocalRepository,
  type LocalRepository,
} from "../data/repository";
import type { GoldPricePoint } from "../domain/gold-prices";
import { usePreferences } from "../preferences/preferences";
import PreferencesProvider from "../preferences/PreferencesProvider";
import { GoldPriceContext } from "./gold-price-context";
import GoldManualPrices from "./GoldManualPrices";
import { createGoldOpening } from "./ledger";
import { updateGoldManualPrice } from "./manual-prices";

const today = "2026-12-18";
const autoPoints: GoldPricePoint[] = [
  {
    brand: "ANTAM",
    source: "fixture",
    publishedDate: today,
    sellPerGram: 2_500_000,
    buybackPerGram: 2_200_000,
    fetchedAt: "2026-12-18T03:00:00.000Z",
  },
];

const databases: Array<{ close(): void }> = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T03:00:00.000Z"));
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  cleanup();
  for (const db of databases.splice(0)) db.close();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function PrivacyToggle() {
  const { toggleAmounts } = usePreferences();
  return (
    <button type="button" onClick={toggleAmounts}>
      Alihkan privasi
    </button>
  );
}

function Harness({
  baseRepo,
  points,
  initialProfile,
}: {
  baseRepo: ReturnType<typeof createLocalRepository>;
  points: GoldPricePoint[];
  initialProfile: Profile;
}) {
  const [profile, setProfile] = useState<Profile>(initialProfile);
  const load = useCallback(async () => {
    setProfile(await readProfile(baseRepo, today));
  }, [baseRepo]);
  const repo = useMemo<LocalRepository>(
    () => ({
      ...baseRepo,
      commit: async (operationId, changes) => {
        const result = await baseRepo.commit(operationId, changes);
        await load();
        return result;
      },
      commitWith: async (operationId, stores, plan) => {
        const result = await baseRepo.commitWith(operationId, stores, plan);
        await load();
        return result;
      },
    }),
    [baseRepo, load],
  );
  if (!profile) return <p>memuat</p>;
  return (
    <ProfileContext.Provider
      value={{
        repo,
        state: { status: "ready", profile },
        retry: vi.fn(),
      }}
    >
      <GoldPriceContext.Provider
        value={{
          state: {
            status: "ready",
            snapshot: { points, generatedAt: "2026-12-18T03:00:00.000Z" },
          },
          refreshStatus: "idle",
          refreshError: null,
          refresh: async () => ({ status: "offline" }),
        }}
      >
        <PrivacyToggle />
        <GoldManualPrices
          profile={profile}
          heldBrands={["ANTAM", "Logam Nusantara"]}
        />
      </GoldPriceContext.Provider>
    </ProfileContext.Provider>
  );
}

async function setup(points: GoldPricePoint[] = autoPoints) {
  const indexedDB = new IDBFactory();
  const db = createDatabase("manual-price-ui-test", {
    indexedDB,
    IDBKeyRange,
  });
  databases.push(db);
  const repo = createLocalRepository(db);
  await startProfile(
    repo,
    crypto.randomUUID(),
    {
      name: "Dompet sintetis",
      openingDate: "2026-12-01",
      openingBalance: "10000000",
    },
    today,
  );
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "ANTAM",
    weight: "1",
    openingCost: "2000000",
  });
  await createGoldOpening(repo, crypto.randomUUID(), {
    brand: "Logam Nusantara",
    weight: "0,5",
    openingCost: "1000000",
  });
  const initialProfile = await readProfile(repo, today);
  render(
    <PreferencesProvider>
      <Harness
        baseRepo={repo}
        points={points}
        initialProfile={initialProfile}
      />
    </PreferencesProvider>,
  );
  await waitFor(() =>
    expect(
      screen.getByRole("heading", { name: "Harga acuan manual" }),
    ).toBeInTheDocument(),
  );
  return { repo, indexedDB };
}

it("fills, masks, edits, and deletes a custom-brand manual price", async () => {
  const { repo } = await setup();
  expect(screen.getByText(/Sumber fixture/)).toBeInTheDocument();
  expect(screen.getByText("Belum ada harga.")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Isi harga manual" }));
  expect(
    screen.getByRole("heading", { name: "Isi harga manual" }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Merek", { exact: true })).toHaveValue(
    "Logam Nusantara",
  );
  fireEvent.change(screen.getByLabelText("Buyback (Rp/gram)"), {
    target: { value: "2150000" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));

  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(
      "Harga manual tersimpan.",
    ),
  );
  expect(screen.getByText("Manual")).toBeInTheDocument();
  expect(screen.getByText(/Sumber Manual/)).toBeInTheDocument();
  expect(screen.getByText(/Acuan dipakai: Manual/)).toBeInTheDocument();
  expect(screen.getAllByText("Rp2.150.000").length).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole("button", { name: "Alihkan privasi" }));
  expect(document.body).not.toHaveTextContent("2.150.000");
  expect(
    screen.queryByRole("button", { name: /Ubah harga manual/ }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Alihkan privasi" }));

  fireEvent.click(
    screen.getByRole("button", { name: /Ubah harga manual Logam Nusantara/ }),
  );
  fireEvent.change(screen.getByLabelText("Buyback (Rp/gram)"), {
    target: { value: "2200000" },
  });
  fireEvent.change(screen.getByLabelText("Tanggal berlaku"), {
    target: { value: "2026-12-17" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Simpan perubahan harga" }),
  );
  await waitFor(() =>
    expect(screen.getByText("17 Desember 2026")).toBeInTheDocument(),
  );
  expect(screen.getAllByText("Rp2.200.000").length).toBeGreaterThan(0);
  const [stored] = await repo.list("goldManualPrices");
  expect(stored).toMatchObject({
    brand: "Logam Nusantara",
    publishedDate: "2026-12-17",
    buybackPerGram: 2_200_000,
    revision: 2,
  });

  fireEvent.click(
    screen.getByRole("button", { name: /Hapus harga manual Logam Nusantara/ }),
  );
  const dialog = screen.getByRole("dialog", {
    name: "Hapus harga manual Logam Nusantara?",
  });
  fireEvent.click(
    dialog.querySelector("button.primary-action") as HTMLButtonElement,
  );
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(
      "Harga manual dihapus.",
    ),
  );
  expect(await repo.list("goldManualPrices")).toEqual([]);
});

it("shows automatic priority on the same date and preserves draft on a stale edit", async () => {
  const { repo, indexedDB } = await setup(autoPoints);
  fireEvent.click(screen.getByRole("button", { name: "Isi harga manual" }));
  fireEvent.change(screen.getByLabelText("Merek", { exact: true }), {
    target: { value: "ANTAM" },
  });
  fireEvent.change(screen.getByLabelText("Buyback (Rp/gram)"), {
    target: { value: "2150000" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));
  await waitFor(() =>
    expect(screen.getByText(/Sumber Manual/)).toBeInTheDocument(),
  );
  expect(screen.getByText(/Acuan dipakai: Otomatis/)).toHaveTextContent(
    "Harga otomatis pada tanggal sama atau lebih baru diutamakan.",
  );

  const [created] = await repo.list("goldManualPrices");
  const secondDb = createDatabase("manual-price-ui-test", {
    indexedDB,
    IDBKeyRange,
  });
  databases.push(secondDb);
  const secondRepo = createLocalRepository(secondDb);
  await updateGoldManualPrice(
    secondRepo,
    crypto.randomUUID(),
    created!,
    {
      brand: created!.brand,
      publishedDate: created!.publishedDate,
      buybackPerGram: "2.300.000",
    },
    today,
  );

  fireEvent.click(
    screen.getByRole("button", { name: /Ubah harga manual ANTAM/ }),
  );
  fireEvent.change(screen.getByLabelText("Buyback (Rp/gram)"), {
    target: { value: "2400000" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Simpan perubahan harga" }),
  );
  await waitFor(() =>
    expect(screen.getAllByRole("alert").at(-1)).toHaveTextContent(
      "Data sudah berubah",
    ),
  );
  expect(screen.getByLabelText("Buyback (Rp/gram)")).toHaveValue("2.400.000");
  fireEvent.click(
    screen.getByRole("button", { name: "Muat ulang harga manual" }),
  );
  const reload = screen.getByRole("dialog", {
    name: "Muat ulang harga manual?",
  });
  await act(async () => {
    fireEvent.click(
      reload.querySelector("button.primary-action") as HTMLButtonElement,
    );
  });
  await waitFor(() =>
    expect(screen.getByLabelText("Buyback (Rp/gram)")).toHaveValue("2.300.000"),
  );
});
