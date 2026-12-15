import { ArrowRight, CalendarClock, Coins } from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router";
import Nominal from "./Nominal";
import { usePreferences, type Theme } from "./preferences/preferences";

function PageTitle({ title }: { title: string }) {
  useEffect(() => {
    document.title = `${title} · KasFlow`;
  }, [title]);

  return (
    <h1 id="page-title" className="page-title">
      {title}
    </h1>
  );
}

export function HomePage() {
  return (
    <>
      <PageTitle title="Beranda" />
      <div className="dashboard-grid">
        <section className="panel balance-panel" aria-labelledby="saldo-title">
          <h2 id="saldo-title">Saldo aktual</h2>
          <Nominal value={null} />
          <p>Tambahkan rekening untuk melihat saldo.</p>
          <Link className="primary-action" to="/mulai">
            Mulai mencatat <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </section>
        <section className="panel quick-panel" aria-labelledby="tagihan-title">
          <h2 id="tagihan-title">
            <CalendarClock size={20} aria-hidden="true" /> Tagihan berikutnya
          </h2>
          <p>Belum ada tagihan aktif.</p>
        </section>
        <section className="panel quick-panel" aria-labelledby="emas-title">
          <h2 id="emas-title">
            <Coins size={20} aria-hidden="true" /> Tabungan emas
          </h2>
          <p>Belum ada catatan emas.</p>
          <Link className="text-link" to="/emas">
            Lihat emas <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section>
        <section
          className="panel quick-panel"
          aria-labelledby="transaksi-title"
        >
          <h2 id="transaksi-title">Transaksi terbaru</h2>
          <p>Belum ada transaksi.</p>
        </section>
      </div>
    </>
  );
}

export function SettingsPage() {
  const { theme, setTheme } = usePreferences();

  return (
    <>
      <PageTitle title="Pengaturan" />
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
