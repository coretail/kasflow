import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { useCallback, useMemo, useState } from "react";
import { createMemoryRouter, Link, RouterProvider } from "react-router";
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
import { createGoldManualPrice, updateGoldManualPrice } from "./manual-prices";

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

function PreferenceControls() {
  const { toggleAmounts, setTheme } = usePreferences();
  return (
    <>
      <button type="button" onClick={toggleAmounts}>
        Alihkan privasi
      </button>
      <button type="button" onClick={() => setTheme("dark")}>
        Tema gelap
      </button>
    </>
  );
}

function Harness({
  baseRepo,
  points,
  updatedPoints,
  initialProfile,
  commitGate,
}: {
  baseRepo: ReturnType<typeof createLocalRepository>;
  points: GoldPricePoint[];
  updatedPoints?: GoldPricePoint[];
  initialProfile: Profile;
  commitGate?: Promise<void>;
}) {
  const [profile, setProfile] = useState<Profile>(initialProfile);
  const [automaticPoints, setAutomaticPoints] = useState(points);
  const load = useCallback(async () => {
    setProfile(await readProfile(baseRepo, today));
  }, [baseRepo]);
  const repo = useMemo<LocalRepository>(
    () => ({
      ...baseRepo,
      commit: async (operationId, changes) => {
        if (commitGate) await commitGate;
        const result = await baseRepo.commit(operationId, changes);
        await load();
        return result;
      },
      commitWith: async (operationId, stores, plan) => {
        if (commitGate) await commitGate;
        const result = await baseRepo.commitWith(operationId, stores, plan);
        await load();
        return result;
      },
    }),
    [baseRepo, commitGate, load],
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
            snapshot: {
              points: automaticPoints,
              generatedAt: "2026-12-18T03:00:00.000Z",
            },
          },
          refreshStatus: "idle",
          refreshError: null,
          refresh: async () => ({ status: "offline" }),
        }}
      >
        <PreferenceControls />
        <button type="button" onClick={() => void load()}>
          Segarkan profil
        </button>
        <button
          type="button"
          onClick={() => setAutomaticPoints(updatedPoints ?? automaticPoints)}
        >
          Ganti harga otomatis
        </button>
        <nav aria-label="Navigasi uji">
          <Link to="/">Beranda</Link>
          <Link to="/riwayat">Riwayat</Link>
          <Link to="/emas/baru?aksi=beli">Beli emas</Link>
          <Link to="/emas/baru?aksi=jual">Jual emas</Link>
          <Link to="/emas/trx-1">Detail emas</Link>
        </nav>
        <GoldManualPrices
          profile={profile}
          heldBrands={["ANTAM", "Logam Nusantara"]}
        />
      </GoldPriceContext.Provider>
    </ProfileContext.Provider>
  );
}

async function setup({
  points = autoPoints,
  updatedPoints,
  initialEntries = ["/emas"],
  initialIndex = initialEntries.length - 1,
  commitGate,
  manuals = [],
}: {
  points?: GoldPricePoint[];
  updatedPoints?: GoldPricePoint[];
  initialEntries?: string[];
  initialIndex?: number;
  commitGate?: Promise<void>;
  manuals?: Array<{
    brand: string;
    publishedDate: string;
    buybackPerGram: string;
  }>;
} = {}) {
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
  for (const manual of manuals) {
    await createGoldManualPrice(repo, crypto.randomUUID(), manual, today);
  }
  const initialProfile = await readProfile(repo, today);
  const router = createMemoryRouter(
    [
      {
        path: "/emas",
        element: (
          <Harness
            baseRepo={repo}
            points={points}
            updatedPoints={updatedPoints}
            initialProfile={initialProfile}
            commitGate={commitGate}
          />
        ),
      },
      { path: "/", element: <p>Beranda tujuan</p> },
      { path: "/riwayat", element: <p>Riwayat tujuan</p> },
      { path: "/emas/baru", element: <p>Form emas tujuan</p> },
      { path: "/emas/:id", element: <p>Detail emas tujuan</p> },
    ],
    { initialEntries, initialIndex },
  );
  render(
    <PreferencesProvider>
      <RouterProvider router={router} />
    </PreferencesProvider>,
  );
  await waitFor(() =>
    expect(
      screen.getByRole("heading", { name: "Harga acuan manual" }),
    ).toBeInTheDocument(),
  );
  return { repo, indexedDB, db, router };
}

function fillDraft(value = "2150000") {
  fireEvent.click(screen.getByRole("button", { name: "Isi harga manual" }));
  fireEvent.change(screen.getByLabelText("Buyback (Rp/gram)"), {
    target: { value },
  });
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
  expect(screen.getAllByText(/Sumber Manual/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Acuan aktif: Manual/)).toBeInTheDocument();
  expect(
    screen.getByText(
      /Harga otomatis belum tersedia; acuan memakai harga manual/,
    ),
  ).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("lebih baru dari harga otomatis");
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
  fireEvent.change(screen.getByLabelText("Tanggal acuan"), {
    target: { value: "2026-12-17" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Simpan perubahan harga" }),
  );
  await waitFor(() =>
    expect(screen.getAllByText("17 Desember 2026").length).toBeGreaterThan(0),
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
  const { repo, indexedDB } = await setup({ points: autoPoints });
  fillDraft();
  fireEvent.change(screen.getByLabelText("Merek", { exact: true }), {
    target: { value: "ANTAM" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));
  await waitFor(() =>
    expect(screen.getByText(/Sumber Manual/)).toBeInTheDocument(),
  );
  expect(screen.getByText(/Acuan aktif: Otomatis/)).toBeInTheDocument();
  expect(
    screen.getByText("Harga otomatis menang pada tanggal yang sama."),
  ).toBeInTheDocument();
  expect(screen.getAllByText("Rp2.200.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp2.150.000").length).toBeGreaterThan(0);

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

it("closes an unchanged draft without confirmation", async () => {
  await setup();
  fireEvent.click(screen.getByRole("button", { name: "Isi harga manual" }));
  fireEvent.click(screen.getByRole("button", { name: "Batal" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Isi harga manual" }),
  ).not.toBeInTheDocument();
});

it("protects dirty drafts from navigation and does not restore discarded drafts", async () => {
  const { router } = await setup();
  fillDraft();
  const beforeUnload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(beforeUnload);
  expect(beforeUnload.defaultPrevented).toBe(true);

  fireEvent.click(screen.getByRole("link", { name: "Beranda" }));
  const dialog = screen.getByRole("dialog", { name: "Buang perubahan?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Batal" }));
  expect(screen.getByLabelText("Buyback (Rp/gram)")).toHaveValue("2.150.000");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("link", { name: "Riwayat" }));
  const discard = screen.getByRole("dialog", { name: "Buang perubahan?" });
  fireEvent.click(
    within(discard).getByRole("button", { name: "Buang perubahan" }),
  );
  await waitFor(() =>
    expect(screen.getByText("Riwayat tujuan")).toBeInTheDocument(),
  );
  await act(async () => {
    await router.navigate("/emas");
  });
  await waitFor(() =>
    expect(
      screen.getByRole("heading", { name: "Harga acuan manual" }),
    ).toBeInTheDocument(),
  );
  expect(
    screen.queryByRole("heading", { name: "Isi harga manual" }),
  ).not.toBeInTheDocument();
});

it.each([
  ["Beranda", "Beranda tujuan"],
  ["Riwayat", "Riwayat tujuan"],
  ["Beli emas", "Form emas tujuan"],
  ["Jual emas", "Form emas tujuan"],
  ["Detail emas", "Detail emas tujuan"],
])(
  "guards add draft against navigation to %s",
  async (linkName, destination) => {
    const { router } = await setup();
    fillDraft();
    fireEvent.click(screen.getByRole("link", { name: linkName }));
    const dialog = screen.getByRole("dialog", { name: "Buang perubahan?" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Buang perubahan" }),
    );
    await waitFor(() =>
      expect(screen.getByText(destination)).toBeInTheDocument(),
    );
    await act(async () => {
      await router.navigate("/emas");
    });
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Harga acuan manual" }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("heading", { name: "Isi harga manual" }),
    ).not.toBeInTheDocument();
  },
);

it("guards edit draft and browser back/forward with discard semantics", async () => {
  const { repo, router } = await setup({
    initialEntries: ["/", "/emas"],
    initialIndex: 1,
    manuals: [
      {
        brand: "UBS",
        publishedDate: today,
        buybackPerGram: "2.150.000",
      },
    ],
  });
  fireEvent.click(
    screen.getByRole("button", { name: /Ubah harga manual UBS/ }),
  );
  fireEvent.change(screen.getByLabelText("Buyback (Rp/gram)"), {
    target: { value: "2200000" },
  });

  act(() => {
    void router.navigate(-1);
  });
  const dialog = screen.getByRole("dialog", { name: "Buang perubahan?" });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Buang perubahan" }),
  );
  await waitFor(() =>
    expect(screen.getByText("Beranda tujuan")).toBeInTheDocument(),
  );

  act(() => {
    void router.navigate(1);
  });
  await waitFor(() =>
    expect(
      screen.getByRole("heading", { name: "Harga acuan manual" }),
    ).toBeInTheDocument(),
  );
  expect(
    screen.queryByRole("heading", { name: "Ubah harga manual UBS" }),
  ).not.toBeInTheDocument();
  const [stored] = await repo.list("goldManualPrices");
  expect(stored?.buybackPerGram).toBe(2_150_000);
});

it("keeps drafts across profile updates, automatic price changes, privacy and theme with no early DB mutation", async () => {
  const updatedPoints: GoldPricePoint[] = [
    ...autoPoints,
    {
      brand: "UBS",
      source: "fixture",
      publishedDate: today,
      sellPerGram: 2_460_000,
      buybackPerGram: 2_160_000,
      fetchedAt: "2026-12-18T03:05:00.000Z",
    },
  ];
  const { repo, db } = await setup({ updatedPoints });
  const operationsBefore = await db.table("operations").count();

  fillDraft("0");
  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));
  await waitFor(() =>
    expect(screen.getAllByRole("alert").at(-1)).toHaveTextContent(
      "Buyback harus Rupiah positif",
    ),
  );
  expect(await db.table("goldManualPrices").count()).toBe(0);
  expect(await db.table("operations").count()).toBe(operationsBefore);

  fireEvent.click(screen.getByRole("button", { name: "Batal" }));
  const dialog = screen.getByRole("dialog", { name: "Buang perubahan?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Batal" }));
  expect(screen.getAllByRole("alert").at(-1)).toHaveTextContent(
    "Buyback harus Rupiah positif",
  );
  expect(screen.getByLabelText("Buyback (Rp/gram)")).toHaveValue("0");

  fireEvent.change(screen.getByLabelText("Buyback (Rp/gram)"), {
    target: { value: "2150000" },
  });
  await createGoldManualPrice(
    repo,
    crypto.randomUUID(),
    {
      brand: "UBS",
      publishedDate: today,
      buybackPerGram: "2.170.000",
    },
    today,
  );
  fireEvent.click(screen.getByRole("button", { name: "Segarkan profil" }));
  await waitFor(() =>
    expect(
      screen.getByRole("heading", { name: "Harga UBS" }),
    ).toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Ganti harga otomatis" }));
  fireEvent.click(screen.getByRole("button", { name: "Tema gelap" }));
  fireEvent.click(screen.getByRole("button", { name: "Alihkan privasi" }));
  expect(
    screen.getByText(
      "Tampilkan nominal untuk mengisi atau mengubah harga manual.",
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Alihkan privasi" }));
  expect(screen.getByLabelText("Buyback (Rp/gram)")).toHaveValue("2.150.000");

  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(
      "Harga manual tersimpan.",
    ),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    await db
      .table("goldManualPrices")
      .filter((row: { brand: string }) => row.brand === "Logam Nusantara")
      .count(),
  ).toBe(1);
});

it("shows automatic-only and missing-price states without manual actions", async () => {
  await setup({ points: autoPoints });
  expect(screen.getByText("Acuan aktif: Otomatis")).toBeInTheDocument();
  expect(screen.getByText(/Sumber fixture/)).toBeInTheDocument();
  expect(
    screen.getByText(
      "Harga otomatis tersedia; belum ada harga manual tersimpan.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("Belum ada harga.")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Ubah harga manual/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Hapus harga manual/ }),
  ).not.toBeInTheDocument();
});

it("shows automatic newer than a stored manual and masks both nominals in privacy mode", async () => {
  await setup({
    points: autoPoints,
    manuals: [
      {
        brand: "ANTAM",
        publishedDate: "2026-12-17",
        buybackPerGram: "2.150.000",
      },
    ],
  });
  expect(screen.getByText("Acuan aktif: Otomatis")).toBeInTheDocument();
  expect(
    screen.getByText("Harga otomatis lebih baru dari harga manual tersimpan."),
  ).toBeInTheDocument();
  expect(screen.getAllByText("Rp2.200.000").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Rp2.150.000").length).toBeGreaterThan(0);
  expect(
    screen.getByRole("button", { name: /Ubah harga manual ANTAM/ }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Alihkan privasi" }));
  expect(document.body).not.toHaveTextContent("2.200.000");
  expect(document.body).not.toHaveTextContent("2.150.000");
  expect(screen.getAllByText("Nominal disembunyikan").length).toBeGreaterThan(
    0,
  );
  expect(
    screen.queryByRole("button", { name: /Ubah harga manual/ }),
  ).not.toBeInTheDocument();
});

it("switches a stored manual reference to arriving automatic on the same date", async () => {
  await setup({
    points: [],
    updatedPoints: [
      ...autoPoints,
      {
        brand: "UBS",
        source: "fixture",
        publishedDate: today,
        sellPerGram: 2_460_000,
        buybackPerGram: 2_200_000,
        fetchedAt: "2026-12-18T03:05:00.000Z",
      },
    ],
    manuals: [
      {
        brand: "UBS",
        publishedDate: today,
        buybackPerGram: "2.150.000",
      },
    ],
  });
  const manualRow = screen
    .getByRole("heading", { name: "Harga UBS" })
    .closest(".account-preview") as HTMLElement;
  expect(
    within(manualRow).getByText("Acuan aktif: Manual"),
  ).toBeInTheDocument();
  expect(
    within(manualRow).getByText(
      "Harga otomatis belum tersedia; acuan memakai harga manual.",
    ),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Ganti harga otomatis" }));
  await waitFor(() =>
    expect(
      within(manualRow).getByText("Acuan aktif: Otomatis"),
    ).toBeInTheDocument(),
  );
  expect(
    within(manualRow).getByText(
      "Harga otomatis menang pada tanggal yang sama.",
    ),
  ).toBeInTheDocument();
  expect(within(manualRow).getAllByText("Rp2.200.000").length).toBeGreaterThan(
    0,
  );
  expect(within(manualRow).getAllByText("Rp2.150.000").length).toBeGreaterThan(
    0,
  );
  expect(
    within(manualRow).getByRole("button", { name: /Ubah harga manual UBS/ }),
  ).toBeInTheDocument();
});

it("blocks navigation while saving without offering discard and completes cleanly", async () => {
  let releaseCommit: () => void = () => {};
  const commitGate = new Promise<void>((resolve) => {
    releaseCommit = resolve;
  });
  await setup({ commitGate });
  fillDraft();
  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Menyimpan…" })).toBeDisabled(),
  );
  fireEvent.click(screen.getByRole("link", { name: "Beranda" }));
  const dialog = screen.getByRole("dialog", {
    name: "Penyimpanan sedang berlangsung",
  });
  expect(
    within(dialog).queryByRole("button", { name: "Buang perubahan" }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Tetap di sini" }),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Menyimpan…" })).toBeDisabled();

  await act(async () => {
    releaseCommit();
  });
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(
      "Harga manual tersimpan.",
    ),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Harga acuan manual" }),
  ).toBeInTheDocument();
});

it("releases a pending internal navigation after a delayed save succeeds without duplicate saves", async () => {
  let releaseCommit: () => void = () => {};
  const commitGate = new Promise<void>((resolve) => {
    releaseCommit = resolve;
  });
  const { repo, db } = await setup({ commitGate });
  const operationsBefore = await db.table("operations").count();
  fillDraft();
  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Menyimpan…" })).toBeDisabled(),
  );
  const form = screen
    .getByRole("button", { name: "Menyimpan…" })
    .closest("form") as HTMLFormElement;
  fireEvent.submit(form);
  fireEvent.click(screen.getByRole("link", { name: "Beranda" }));
  expect(
    screen.getByRole("dialog", { name: "Penyimpanan sedang berlangsung" }),
  ).toBeInTheDocument();

  await act(async () => {
    releaseCommit();
  });
  await waitFor(() =>
    expect(screen.getByText("Beranda tujuan")).toBeInTheDocument(),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(await repo.list("goldManualPrices")).toHaveLength(1);
  expect(await db.table("operations").count()).toBe(operationsBefore + 1);
});

it("preserves the draft and error after a delayed save failure during navigation", async () => {
  let rejectCommit: (error: Error) => void = () => {};
  const commitGate = new Promise<void>((_, reject) => {
    rejectCommit = reject;
  });
  await setup({ commitGate });
  fillDraft();
  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Menyimpan…" })).toBeDisabled(),
  );
  fireEvent.click(screen.getByRole("link", { name: "Beranda" }));
  const savingDialog = screen.getByRole("dialog", {
    name: "Penyimpanan sedang berlangsung",
  });
  expect(
    within(savingDialog).queryByRole("button", { name: "Buang perubahan" }),
  ).not.toBeInTheDocument();

  await act(async () => {
    rejectCommit(new Error("Kegagalan sintetis"));
  });
  await waitFor(() =>
    expect(screen.getAllByRole("alert").at(-1)).toHaveTextContent(
      "Penyimpanan tidak dapat diakses",
    ),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Buyback (Rp/gram)")).toHaveValue("2.150.000");
  expect(
    screen.getByRole("heading", { name: "Isi harga manual" }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("link", { name: "Beranda" }));
  const discard = screen.getByRole("dialog", { name: "Buang perubahan?" });
  fireEvent.click(within(discard).getByRole("button", { name: "Batal" }));
  expect(screen.getAllByRole("alert").at(-1)).toHaveTextContent(
    "Penyimpanan tidak dapat diakses",
  );
  expect(screen.getByLabelText("Buyback (Rp/gram)")).toHaveValue("2.150.000");
});

it("completes browser Back after a delayed save succeeds without discard dialog", async () => {
  let releaseCommit: () => void = () => {};
  const commitGate = new Promise<void>((resolve) => {
    releaseCommit = resolve;
  });
  const { router, repo } = await setup({
    commitGate,
    initialEntries: ["/", "/emas"],
    initialIndex: 1,
  });
  fillDraft();
  fireEvent.click(screen.getByRole("button", { name: "Simpan harga manual" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Menyimpan…" })).toBeDisabled(),
  );
  act(() => {
    void router.navigate(-1);
  });
  const dialog = screen.getByRole("dialog", {
    name: "Penyimpanan sedang berlangsung",
  });
  expect(
    within(dialog).queryByRole("button", { name: "Buang perubahan" }),
  ).not.toBeInTheDocument();

  await act(async () => {
    releaseCommit();
  });
  await waitFor(() =>
    expect(screen.getByText("Beranda tujuan")).toBeInTheDocument(),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(await repo.list("goldManualPrices")).toHaveLength(1);
});
