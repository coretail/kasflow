import { Route, Routes } from "react-router";
import AppShell from "./AppShell";
import OnboardingPage from "./accounts/OnboardingPage";
import ProfileProvider from "./accounts/ProfileProvider";
import { HomePage, SettingsPage, EmptyPage } from "./pages";
import GoldPriceProvider from "./gold/GoldPriceProvider";
import GoldPage from "./gold/GoldPage";
import GoldTransactionPage from "./gold/GoldTransactionPage";
import { GoldDetailPage } from "./gold/GoldDetail";
import { GoldTransactionEditPage } from "./gold/GoldTransactionPage";
import PreferencesProvider from "./preferences/PreferencesProvider";
import {
  CashDetailPage,
  CashEditorPage,
} from "./transactions/TransactionPages";
import HistoryPage from "./history/HistoryPage";
import {
  BillDetailPage,
  BillsPage,
  LiabilityEditorPage,
} from "./liabilities/LiabilityPages";
import {
  CreatePaymentPage,
  EditPaymentPage,
  PaymentDetailPage,
} from "./liabilities/PaymentPages";

export default function App() {
  return (
    <PreferencesProvider>
      <GoldPriceProvider>
        <ProfileProvider>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<HomePage />} />
              <Route path="mulai" element={<OnboardingPage />} />
              <Route path="riwayat" element={<HistoryPage />}>
                <Route path=":id" element={<CashDetailPage />} />
                <Route path=":id/ubah" element={<CashEditorPage />} />
              </Route>
              <Route path="baru" element={<CashEditorPage />} />
              <Route path="emas" element={<GoldPage />}>
                <Route path="baru" element={<GoldTransactionPage />} />
                <Route path=":id" element={<GoldDetailPage />} />
                <Route
                  path=":id/ubah"
                  element={<GoldTransactionEditPage base="/emas" />}
                />
              </Route>
              <Route path="tagihan" element={<BillsPage />} />
              <Route path="tagihan/:id" element={<BillDetailPage />} />
              <Route
                path="tagihan/:id/ubah"
                element={<LiabilityEditorPage />}
              />
              <Route path="tagihan/:id/bayar" element={<CreatePaymentPage />} />
              <Route
                path="tagihan/:id/pembayaran/:paymentId"
                element={<PaymentDetailPage />}
              />
              <Route
                path="tagihan/:id/pembayaran/:paymentId/ubah"
                element={<EditPaymentPage />}
              />
              <Route path="pengaturan" element={<SettingsPage />} />
              <Route
                path="*"
                element={<EmptyPage title="Halaman tidak ditemukan" />}
              />
            </Route>
          </Routes>
        </ProfileProvider>
      </GoldPriceProvider>
    </PreferencesProvider>
  );
}
