import { Link } from "react-router";
import AccountsPanel from "./accounts/AccountsPanel";
import PageTitle from "./PageTitle";
import { usePreferences, type Theme } from "./preferences/preferences";
import Dashboard from "./reports/DashboardPage";

export function HomePage() {
  return <Dashboard />;
}

export function SettingsPage() {
  const { theme, setTheme } = usePreferences();

  return (
    <>
      <PageTitle title="Pengaturan" />
      <AccountsPanel />
      <section className="panel max-w-[560px]" aria-labelledby="tampilan-title">
        <h2 id="tampilan-title">Tampilan</h2>
        <label className="theme-label" htmlFor="tema">
          Tema
        </label>
        <select
          id="tema"
          className="control"
          value={theme}
          onChange={(event) => setTheme(event.target.value as Theme)}
        >
          <option value="system">Ikuti sistem</option>
          <option value="light">Terang</option>
          <option value="dark">Gelap</option>
        </select>
      </section>
    </>
  );
}

export function EmptyPage({ title }: { title: string }) {
  return (
    <>
      <PageTitle title={title} />
      <div className="panel max-w-[560px]">
        <p>
          {title === "Halaman tidak ditemukan"
            ? "Periksa alamat halaman atau kembali ke Beranda."
            : "Halaman ini sedang disiapkan."}
        </p>
        <Link className="text-link" to="/">
          Kembali ke Beranda
        </Link>
      </div>
    </>
  );
}
