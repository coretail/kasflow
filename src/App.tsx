import { Route, Routes } from "react-router";
import AppShell from "./AppShell";
import OnboardingPage from "./accounts/OnboardingPage";
import ProfileProvider from "./accounts/ProfileProvider";
import { HomePage, SettingsPage, EmptyPage } from "./pages";
import PreferencesProvider from "./preferences/PreferencesProvider";

export default function App() {
  return (
    <PreferencesProvider>
      <ProfileProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="mulai" element={<OnboardingPage />} />
            <Route path="riwayat" element={<EmptyPage title="Riwayat" />} />
            <Route
              path="riwayat/:id"
              element={<EmptyPage title="Detail transaksi" />}
            />
            <Route path="baru" element={<EmptyPage title="Tambah catatan" />} />
            <Route path="emas" element={<EmptyPage title="Tabungan emas" />} />
            <Route path="tagihan" element={<EmptyPage title="Tagihan" />} />
            <Route
              path="tagihan/:id"
              element={<EmptyPage title="Detail tagihan" />}
            />
            <Route path="pengaturan" element={<SettingsPage />} />
            <Route
              path="*"
              element={<EmptyPage title="Halaman tidak ditemukan" />}
            />
          </Route>
        </Routes>
      </ProfileProvider>
    </PreferencesProvider>
  );
}
